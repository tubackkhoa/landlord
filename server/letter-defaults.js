// The text an agency starts with. It is a plain-language draft for assured periodic tenancies in England, not legal advice: an agency
// admin has to read, change and save it before an agreement can be written with it (letters.js).
export const AGREEMENT = `# 1. The parties
Landlord: {{landlords}}
Landlord's address for notices, in England or Wales: {{landlord_address}}
Agent: {{agency}}, {{agency_address}}
Agent's phone and email: {{agency_phone}}, {{agency_email}}
Tenants, together and each responsible for the whole of this agreement: {{tenants}}
Also allowed to live at the property: {{occupiers}}

# 2. The property and the tenancy
Property: {{property}}
The tenancy starts on {{start_date}}. It is an assured periodic tenancy: it has no end date and runs from one rent period to the next.

# 3. Rent
The rent is {{rent}}, paid {{rent_frequency}}.
Rent is due on: {{rent_day}}
The first payment covers a shorter period and is {{first_payment}}.
The first payment is due on: {{first_payment_date}}
Pay to: {{bank_details}}
Payment reference: {{payment_reference}}
The landlord can only raise the rent with the notice in section 13 of the Housing Act 1988 (Form 4A), no more than once a year and with at least 2 months' notice. The tenant can ask the First-tier Tribunal to decide if the new rent is higher than the market rent.

# 4. Bills
{{bills}}.

# 5. Deposit
The deposit is {{deposit}}. It is protected with {{deposit_scheme}} and held by the {{deposit_holder}}.
Holding deposit already paid and taken off the first payment: {{holding_deposit}}
The tenant gets the details of the protection within 30 days of paying the deposit.

# 6. The tenant agrees to
- pay the rent on time
- live in the property as their only or main home, and not sublet it without written permission
- take reasonable care of the property and tell the landlord or agent quickly about repairs
- not cause nuisance to neighbours, and not use the property for anything illegal
- let the landlord or agent in for repairs and inspections with at least 24 hours' written notice, except in an emergency

# 7. The landlord agrees to
- let the tenant live in the property without interference
- keep the structure, outside, heating, hot water, gas, electricity and sanitary fittings in repair, as section 11 of the Landlord and Tenant Act 1985 requires
- keep the property fit for human habitation through the tenancy, as section 9A of the same Act requires
- have the electrical installation checked at least every 5 years, and any gas appliances every year, and give the tenant the records

# 8. Pets and changes for disabled people
The tenant may ask in writing to keep a pet. The landlord may not refuse without a good reason.
A disabled tenant may ask for permission to make improvements that they need because of their disability. The landlord may not refuse without a good reason.

# 9. Ending the tenancy
The tenant can end the tenancy with at least 2 months' written notice, ending on the last day of a rent period.
The landlord can only end the tenancy with a court order, on a ground in Schedule 2 to the Housing Act 1988 and after the written notice that the ground needs.

# 10. Additional clauses
{{clauses}}

# 11. Signatures
Signed electronically by the tenants and by: {{signed_by}}. The signature record lists who signed and when.
`;
export const OFFER = `Date: {{today}}
To: {{landlords}}

We have received an offer for your property. Please read the details and tell us whether you accept it.

# The offer
Property: {{property}}
Tenants: {{tenants}}
Also living at the property: {{occupiers}}
Start date: {{start_date}}
Rent: {{rent}}, paid {{rent_frequency}}
Deposit: {{deposit}}, protected with {{deposit_scheme}}
Bills: {{bills}}

# Special conditions
{{special_conditions}}

# What happens next
If you accept, we carry on with the references and prepare the tenancy agreement for you to sign.

{{agency}}
{{agency_phone}}, {{agency_email}}
`;
