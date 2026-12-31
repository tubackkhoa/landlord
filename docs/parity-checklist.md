# Parity with the reference site

Compared page by page on 31 December 2026 (agent account, read-only). Emails were tested against a pretend mailbox, not a real one. `[x]` built and tested, `[ ]` to do, `[-]` needs an outside company or licence.

## Tenancy
- [x] Terms: rent frequency, day, standing order reference, first period shorter, countersigned by, bills, clauses, special conditions
- [x] Types: corporate let, licence, non-AST, external
- [x] Created by and assigned administrator can be changed
- [x] Agreement written from a template, draft preview, signature count
- [x] Offer notice to the landlord: draft, send, landlord accepts, "Landlord offer" step
- [x] Tenancy guide: revise, tenants sign again
- [x] Rent shares, permitted occupiers
- [x] Add, edit and delete one tenant
- [x] Cancel the tenancy offer, tenants are emailed
- [x] Activity log
- [x] Rent review: notice rules, bills, earlier increases, notice document
- [x] Progress steps, reminders, move-in payment, deposit received, tenancy end date and move out
- [x] First payment: one rent period or a shorter amount, with its date; a longer holding deposit deadline
- [x] The offer notice is offered at the top while the tenants sign up; a tenant without references needs a current address
- [x] Move-in payment online with Stripe (card, pay by bank): test and live keys per agency, tried from start to finish in Stripe's sandbox
- [ ] Going live with Stripe: needs an approved business account and one small real payment first
- [-] Monthly rent collection, Goodlord Guarantor, comparable rents

## Tenant page
- [x] Payments, Referencing, Documents, Emails tabs
- [x] Emails: read, send to myself, send again
- [x] Referencing: ID, credit, residential, income sections; accept, reject, request a guarantor; activity feed
- [x] Send the reference report to the landlord
- [-] Credit, PEP and sanctions checks, open banking income, digital right to rent

## Landlord
- [x] Company landlord, name parts, greeting, date of birth, section 48 address, joint account, registration and licence numbers, agent signs for the landlord
- [x] AML status recorded by hand, with history
- [-] AML checks

## Property
- [x] Type, bathrooms, floor area, listing link, registration number and date, Economy 7, standing order reference
- [x] Create a tenancy from the property; licence status confirmed by the agent
- [-] Licence lookup, ordering certificates

## Lists and other pages
- [x] Filters on tenancies, landlords, properties, referencing, claims, applications
- [x] Claims: reference statuses, payments, CSV
- [x] Terms of business: set-up fee, sole or multi agency, certificates, services, clauses, preview
- [x] References outside a tenancy: applicant page, four checks, guarantor, activity feed, decision
- [x] Archive and restore applications
- [x] Home page: All / Renewals / New work as filters
- [x] Ask SmartProp, the assistant at the bottom right: topics, questions about the agency's records, how the site works and the renting rules. Read-only; names and addresses in the records are not sent to the AI service
- [x] Company details, users, export, remittance emails
- [-] mydeposits and TDS connections, invoices paid through Goodlord

## Tenant and landlord portals
- [x] Every page opened at computer and phone size with test accounts
- [x] Compared page by page with a test landlord and a test tenant on the reference
- [x] Landlord: tenancy details page with the agreement, offer notice and reference report; add a move out for a let-only home that is not an HMO
- [x] Tenant application: details confirmed, documents by email agreed, documents opened before they are confirmed or signed, all questions about the home and its households, completed steps can be edited
- [x] Tenant: move-in checklist (broadband, utilities, own details, moving day)
- [x] Agent: sees people and households, with a hint when the home may be an HMO
- [ ] The tenant's signing and paying pages on the reference: not seen, because that stage can cost money there. Ours are built and tested
- [-] Partner offers for tenants (bills, removals, credit score, pet insurance): they need contracts with those companies

## Test services
- [x] Identity, credit, income, guarantor, licence, comparable rents, deposit registration, rent protection, suppliers, direct debit: example results on a tenancy, marked TEST and kept apart from it. Off until an admin switches them on
- [-] The real services: each needs a provider
