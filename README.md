# Vendor Onboarding Desk

Takes a vendor submission, runs it through a six-stage verification pipeline, and returns **APPROVED**, **PENDING** or **REJECTED** with the reasoning for every check. For anything not approved, it drafts the email telling the vendor what to fix.

Everything runs in the browser. There is no server to keep alive, and the build is a single HTML file.

```bash
npm install
npm run dev      # develop
npm test         # engine tests, including the five presets on real PDFs
npm run build    # writes dist/index.html
```

## Process map

```
Form / JSON / PDFs
      |
1. Schema & completeness ....... missing or malformed field        -> PENDING
2. Tax ID validation ........... wrong format for the country      -> PENDING
                                 right format, impossible number   -> REJECTED
3. Entity & bank cross-ref ..... close name, trading name, typo    -> PENDING
                                 IBAN and account number disagree  -> PENDING
                                 different entity                  -> REJECTED
4. Compliance documents ........ missing, wrong, expired, unread   -> PENDING
                                 bank letter names someone else    -> REJECTED
5. Duplicate & risk screening .. bank account or tax ID in use     -> REJECTED
                                 known vendor, new bank details    -> PENDING (call back)
6. Decision & follow-up ........ any reject > any pending > approve
```

Stages never stop early, so the vendor gets every problem in one email.

## Where things live

| Path | What it holds |
|---|---|
| `src/engine/policy.ts` | Tunable rules: name threshold, required documents, reply window |
| `src/engine/countries.ts` | Tax ID formats and check digits for 8 countries. Add a country here |
| `src/engine/names.ts` | Company name comparison |
| `src/engine/documents.ts` | Reading fields out of document text |
| `src/engine/stages/` | Stages 1 to 5, one file each |
| `src/engine/decision.ts` | The decision rule |
| `src/engine/followup.ts` | The vendor email |
| `src/engine/pipeline.ts` | Runs the stages and streams progress to the screen |
| `src/ui/` | The interface (React, Tailwind CSS). Design tokens are at the top of `styles.css` |
| `src/ui/vendorFile.ts` | Turns check results into the field-by-field vendor file |
| `src/data/` | Demo presets and sample history |
| `samples/` | The fictional PDFs used by the presets. Also handy for trying uploads |

## Design decisions

- **Rules decide, the LLM assists.** The LLM fills gaps when a document has an unusual layout, and words the opening and closing of the email. It never sees or sets the decision. A value it extracts is discarded unless it literally appears in the document, and the email checklist always comes from the rules.
- **Wrong format is PENDING, impossible number is REJECTED.** A US EIN on a UK form is usually an honest mistake. A number that looks right but fails its check digit was never issued.
- **The email leaves things out on purpose.** If a bank account belongs to another vendor, the buyer sees which one and the applicant does not.
- **Same company, same tax ID, same bank is a re-verification,** not a duplicate. Same company with a *new* bank account is held for a phone call.
- **The risk score is informational.** It helps triage and never drives the outcome.

## AI assist (optional)

Click **AI assist** and add a key for Google Gemini, OpenRouter, or any OpenAI-compatible endpoint. The key is kept in the browser tab only. With no key, or if the provider fails, the built-in rules and template take over.

GitHub Models was the original candidate, but GitHub retired it on 30 July 2026.

## JSON input

The app reads both its own layout (`company`, `banking`, `tax`, `documents`) and the export layout (`company_details`, `banking_info`, `tax_registration`, `compliance_documents`). Upload several files at once to run them as a batch. A `verified` flag in a file is ignored: a vendor cannot vouch for its own documents.

## Assumptions and limits

- Check digits prove a number is well formed, not that it is registered. Production use would add IRS TIN matching, VIES or HMRC lookups, and bank account verification.
- There is no sanctions screening.
- Scanned documents have no text layer, so they are held as PENDING with a request for a text-based PDF.
- History lives in the browser's local storage, bank details included. That suits a demo with fictional data, not real vendors.
- The email is drafted, not sent.
- A W-8BEN from a non-US company is accepted with a note, since companies normally file W-8BEN-E.

## Deploying

`.github/workflows/deploy.yml` tests, builds and publishes to GitHub Pages on every push to `main`. Set **Settings > Pages > Source** to **GitHub Actions** once.
