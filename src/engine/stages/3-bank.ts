import type { Check, StageContext } from '../types';
import { compareNames, percent, parseName } from '../names';
import { findCountry } from '../countries';
import { compact, ibanParts, ibanProblem, mask, sameAccount, validAba } from '../bank';
import { POLICY } from '../policy';

/** Stage 3: does the bank account belong to the company we would be paying? */
export function checkBank({ submission: s }: StageContext): Check[] {
  return [holderCheck(s), ...numberChecks(s)];
}

function holderCheck({ company, banking }: StageContext['submission']): Check {
  const label = 'Account holder vs legal name';
  if (!company.legalName.trim() || !banking.accountHolder.trim()) {
    return { label, outcome: 'skip', reason: 'One of the names is missing. Stage 1 has already asked for it.' };
  }
  const result = compareNames(company.legalName, banking.accountHolder);
  const values: [string, string][] = [
    ['Legal name', company.legalName], ['Account holder', banking.accountHolder], ['Similarity', percent(result.score)],
  ];
  const rule = `Equal after normalisation passes. ${percent(POLICY.nameReview)} or more needs clarification. Below that is treated as a different entity.`;
  if (result.verdict === 'exact' || result.verdict === 'equivalent') return { label, outcome: 'pass', reason: result.explanation, values, rule };

  // A trading name on the account is common and explainable, so ask rather than reject.
  if (company.dba.trim() && ['exact', 'equivalent'].includes(compareNames(company.dba, banking.accountHolder).verdict)) {
    return {
      label, outcome: 'pending', values: [...values, ['DBA', company.dba]], rule, issueKey: 'bank-holder',
      reason: 'The account is held in the trading name (DBA), not the legal name.',
      action: `Your bank account is held under your trading name "${company.dba}". Send a DBA registration certificate, or a bank letter linking that name to "${company.legalName}".`,
    };
  }
  if (result.verdict === 'review') {
    return {
      label, outcome: 'pending', values, rule, issueKey: 'bank-holder', reason: result.explanation,
      action: `The account holder name "${banking.accountHolder}" does not exactly match your legal name "${company.legalName}". Correct whichever is wrong, or send a bank letter confirming that the account belongs to "${company.legalName}".`,
    };
  }
  const personal = parseName(banking.accountHolder).form ? '' : ' The holder has no company suffix, so it may be a personal account.';
  return {
    label, outcome: 'reject', values, rule, issueKey: 'bank-holder',
    reason: `${result.explanation}${personal} Paying this account could send money to a third party.`,
    action: `We can only pay an account held in the name of "${company.legalName}". The account submitted is held by "${banking.accountHolder}". To reapply, provide an account in your company's legal name, with a bank verification letter.`,
    withheld: 'That the name mismatch was assessed as a payment fraud risk.',
  };
}

/** An IBAN already contains the account number. If both are given they must agree, or we cannot tell where money would go. */
function ibanAgreement(banking: StageContext['submission']['banking']): Check[] {
  const inside = ibanParts(banking.iban);
  if (!inside || !banking.accountNumber.trim()) return [];
  const label = 'IBAN vs account number';
  const accountOk = sameAccount(inside.account, banking.accountNumber);
  const codeOk = !inside.bankCode || !banking.routingNumber.trim() || inside.bankCode === compact(banking.routingNumber);
  const values: [string, string][] = [
    ['Account number', mask(banking.accountNumber)], ['Account inside IBAN', mask(inside.account)],
    ...(inside.bankCode && banking.routingNumber.trim() ? [['Sort code', compact(banking.routingNumber)], ['Sort code inside IBAN', inside.bankCode]] as [string, string][] : []),
  ];
  const rule = 'The IBAN and the separate bank details must describe the same account';
  if (accountOk && codeOk) return [{ label, outcome: 'pass', reason: 'The IBAN contains the same details as those given separately.', values, rule }];
  const what = [!accountOk && 'account number', !codeOk && 'sort code'].filter(Boolean).join(' and ');
  return [{
    label, outcome: 'pending', values, rule, issueKey: 'iban-account',
    reason: `The ${what} given separately ${what.includes(' and ') ? 'do' : 'does'} not match the IBAN, so these details describe two different accounts.`,
    action: `Your IBAN ending ${compact(banking.iban).slice(-4)} does not match the ${what} you gave separately. Confirm which account is correct and send matching details, copied from a bank statement.`,
  }];
}

function numberChecks({ company, banking }: StageContext['submission']): Check[] {
  const pack = findCountry(company.country);
  const out: Check[] = [];

  if (banking.iban.trim()) {
    const problem = ibanProblem(banking.iban);
    out.push(problem
      ? { label: 'IBAN check digits', outcome: 'pending', reason: problem, rule: 'ISO 13616 modulus-97', values: [['IBAN', mask(banking.iban)]], issueKey: 'iban', action: `Check your IBAN ending ${compact(banking.iban).slice(-4)}: ${problem} Copy it directly from your bank statement.` }
      : { label: 'IBAN check digits', outcome: 'pass', reason: 'Length and modulus-97 check digits are correct.', values: [['IBAN', mask(banking.iban)]] });
    if (!problem) out.push(...ibanAgreement(banking));
    const ibanCountry = compact(banking.iban).slice(0, 2);
    if (!problem && pack && ibanCountry !== pack.code) {
      out.push({
        label: 'Bank country vs company country', outcome: 'pending', reason: `The account is in ${ibanCountry} but the company is registered in ${pack.name}. This can be legitimate, but it needs an explanation.`,
        values: [['Company country', pack.code], ['IBAN country', ibanCountry]],
        action: `Your bank account is in a different country (${ibanCountry}) from your company (${pack.name}). Explain why, or provide an account in ${pack.name}.`,
      });
    }
    return out;
  }

  const routing = compact(banking.routingNumber);
  if (!pack || !routing) return out;
  const { routingLabel, routingPattern, routingFormat } = pack.bank;
  const shapeOk = routingPattern.test(routing);
  const ok = shapeOk && (pack.code !== 'US' || validAba(routing));
  const rule = pack.code === 'US' ? '9 digits with a valid ABA checksum' : routingFormat;
  out.push(ok
    ? { label: 'Bank routing', outcome: 'pass', reason: `The ${routingLabel} is valid (${rule}).`, values: [[routingLabel, routing], ['Account', mask(banking.accountNumber)]], rule }
    : {
        label: 'Bank routing', outcome: 'pending', rule, values: [[routingLabel, routing]],
        reason: shapeOk ? 'The routing number has 9 digits but fails the ABA checksum, so at least one digit is wrong.' : `The ${routingLabel} should have ${routingFormat}.`,
        action: `Check your ${routingLabel} "${routing}": it should be ${rule}. Copy it from a bank statement or cheque.`,
      });
  return out;
}
