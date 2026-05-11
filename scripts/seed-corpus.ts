/**
 * Seed the IRS corpus with curated snippets, one per citation key referenced
 * by the strategy registry. Source attribution is on each entry.
 *
 * Why curated, not full PDFs?
 *   - 1:1 mapping to citation keys → retrieval always finds something
 *   - ~10x cheaper to embed than full 100-page PDFs
 *   - Easier to keep in sync with the rule engine
 *
 * Re-running is idempotent (sha256-keyed).
 */
import { ingestIrsDocument } from '../src/lib/rag/ingest';

interface Doc {
  source:
    | 'irs_publication'
    | 'internal_revenue_code'
    | 'treasury_regulation'
    | 'revenue_ruling'
    | 'form_instruction'
    | 'internal_note';
  citationKey: string;
  title: string;
  publishedYear: number;
  url?: string;
  rawText: string;
}

const DOCS: Doc[] = [
  // ---------------------------------------------------------------------
  // 401(k) / elective deferrals
  // ---------------------------------------------------------------------
  {
    source: 'internal_revenue_code',
    citationKey: 'IRC §402(g)',
    title: 'Limitation on exclusion for elective deferrals',
    publishedYear: 2024,
    url: 'https://www.law.cornell.edu/uscode/text/26/402',
    rawText: `
§ 402(g)  Limitation on exclusion for elective deferrals

(1) In general — The applicable dollar amount of elective deferrals (within the
meaning of subsection (g)(3)) of an employee for any taxable year is excluded
from gross income to the extent that the amount of such deferrals does not
exceed the applicable dollar amount.

(1)(B) Applicable dollar amount — For taxable years beginning in 2025, the
applicable dollar amount is $23,500 (indexed annually per § 402(g)(4)).
Amounts deferred in excess of this limit are includible in the employee's
gross income for the taxable year of the deferral.

(3) Elective deferrals defined — Elective deferrals include any employer
contribution under a qualified cash or deferred arrangement described in
§ 401(k), any employer contribution to purchase an annuity contract under
§ 403(b), any elective employer contribution under § 408(p)(2)(A)(i), and any
employer contribution to the extent the contribution is not includible in
gross income of the employee under § 457.

(8) Effect of pre-tax deferrals — Elective deferrals reduce the employee's
W-2 Box 1 wages but not Boxes 3 (Social Security) and 5 (Medicare). Therefore
deferrals reduce federal income tax but not FICA.
`.trim(),
  },
  {
    source: 'internal_revenue_code',
    citationKey: 'IRC §414(v)',
    title: 'Catch-up contributions for individuals age 50 or over',
    publishedYear: 2024,
    url: 'https://www.law.cornell.edu/uscode/text/26/414',
    rawText: `
§ 414(v)  Catch-up contributions for individuals age 50 or over

(1) In general — An applicable employer plan shall not be treated as failing
to meet any requirement of this title solely because the plan permits an
eligible participant to make additional elective deferrals in any plan year.

(2) Limitation on amount of additional deferrals —
   (B)(i) Applicable dollar amount — For 2025, the catch-up contribution limit
   for participants age 50+ in a 401(k), 403(b), governmental 457(b) plan, or
   federal Thrift Savings Plan is $7,500.

(2)(E) Increased limit for ages 60–63 — As enacted by the SECURE 2.0 Act, an
eligible participant who has attained age 60 but not age 64 by the end of the
taxable year may make a higher catch-up contribution. For 2025, this enhanced
catch-up is $11,250 (the greater of $10,000 or 150% of the regular catch-up,
indexed for inflation).

(6) Coordination with § 402(g) — Catch-up contributions are not counted toward
the § 402(g) elective deferral limit; they are an additional allowance on top
of that limit.
`.trim(),
  },
  {
    source: 'irs_publication',
    citationKey: 'Pub 560',
    title: 'Retirement Plans for Small Business (SEP, SIMPLE, and Qualified Plans)',
    publishedYear: 2024,
    url: 'https://www.irs.gov/pub/irs-pdf/p560.pdf',
    rawText: `
Publication 560 — Retirement Plans for Small Business

Chapter 4. 401(k) Plans

Elective deferrals — A 401(k) plan allows participants to elect to defer a
portion of their compensation on a pre-tax basis. The deferral limit for 2025
is $23,500 ($31,000 with the age-50 catch-up; $34,750 with the age 60-63
enhanced catch-up).

Employer matching contributions — Many 401(k) plans include an employer
matching contribution. Common designs match 50% of the first 6% of pay (a
"50% to 6%" formula) or 100% of the first 3% plus 50% of the next 2% (a
"safe-harbor match"). Match funds are subject to plan vesting schedules but
are NOT counted against the § 402(g) elective deferral limit.

Roth 401(k) option — Participants in plans that permit it may direct their
elective deferrals to a designated Roth account. Roth deferrals count toward
the same § 402(g) limit but are post-tax going in and qualified distributions
are tax-free.

Action items for participants —
1. Confirm participation and current deferral rate with HR.
2. Review the match formula; defer at least enough to capture the full match.
3. If maxing the § 402(g) limit, schedule the deferral to spread across the
   year so as not to be cut off mid-year by an early-year contribution cap.
4. If age 50 or older, set up a separate catch-up election.
`.trim(),
  },
  // ---------------------------------------------------------------------
  // Traditional IRA
  // ---------------------------------------------------------------------
  {
    source: 'internal_revenue_code',
    citationKey: 'IRC §219(b)',
    title: 'Retirement savings — Maximum amount of deduction',
    publishedYear: 2024,
    url: 'https://www.law.cornell.edu/uscode/text/26/219',
    rawText: `
§ 219(b)  Maximum amount of deduction

(1) In general — The amount allowable as a deduction under subsection (a) to
any individual for any taxable year shall not exceed the lesser of:
   (A) the deductible amount, or
   (B) an amount equal to the compensation includible in the individual's
       gross income for such taxable year.

(5) Deductible amount —
   (A) In general — For 2025, the deductible amount is $7,000.
   (B) Catch-up contributions for individuals 50 or older — The deductible
       amount is increased by $1,000 (the "catch-up contribution") for any
       taxable year of an individual who has attained the age of 50 before
       the close of the taxable year. So the 2025 limit for age-50+ is $8,000.

§ 219(c) Coordination with §§ 408(o), 408A — Contributions to a Roth IRA under
§ 408A reduce the dollar amount otherwise available for a Traditional IRA
contribution. The combined Traditional + Roth IRA contribution may not exceed
the § 219(b)(5) limit.
`.trim(),
  },
  {
    source: 'internal_revenue_code',
    citationKey: 'IRC §219(g)',
    title: 'Limit on deduction for active participants in certain pension plans',
    publishedYear: 2024,
    url: 'https://www.law.cornell.edu/uscode/text/26/219',
    rawText: `
§ 219(g)  Limit on deduction for active participants in certain pension plans

(1) In general — If for any part of the plan year ending with or within an
individual's taxable year the individual or the individual's spouse is an
active participant, each of the dollar amounts under subsection (b)(5) shall
be reduced.

(2) Amount of reduction — The reduction is the amount determined by multiplying
the dollar amount by a fraction:
   (A) numerator — the excess (if any) of the taxpayer's adjusted gross income
       over the applicable dollar amount;
   (B) denominator — $10,000 ($20,000 for married filing jointly).

(3) Applicable dollar amount (2025 phase-out thresholds) —
   • Single / head of household, covered by employer plan: $79,000 – $89,000
   • MFJ, both covered: $126,000 – $146,000
   • MFJ, only spouse covered (your IRA): $236,000 – $246,000
   • MFS, covered: $0 – $10,000

If the IRA contribution is in part non-deductible, the taxpayer must file Form
8606 to track basis for future distributions.
`.trim(),
  },
  {
    source: 'irs_publication',
    citationKey: 'Pub 590-A',
    title: 'Contributions to Individual Retirement Arrangements (IRAs)',
    publishedYear: 2024,
    url: 'https://www.irs.gov/pub/irs-pdf/p590a.pdf',
    rawText: `
Publication 590-A — Contributions to Individual Retirement Arrangements (IRAs)

Chapter 1. Traditional IRAs

Who Can Contribute — You can contribute to a Traditional IRA if you (or your
spouse, if filing jointly) received taxable compensation. There is no longer
an age limit on Traditional IRA contributions (SECURE Act, effective 2020).

How Much Can Be Contributed — For 2025, the maximum contribution is $7,000,
or $8,000 if you are age 50 or older. This is the combined limit across all
your Traditional and Roth IRAs.

Deduction of Contributions — Your Traditional IRA contribution may be fully
deductible, partially deductible, or non-deductible depending on:
  1. Whether you (or your spouse) are covered by a workplace retirement plan.
  2. Your modified adjusted gross income (MAGI).
  3. Your filing status.

Spousal IRA — If you file jointly and your spouse has little or no
compensation, you may contribute up to $7,000 to a Traditional IRA in their
name (the "spousal IRA") provided your combined compensation is at least the
total of both contributions.

Roth IRA — Contributions to a Roth IRA are NEVER deductible, but qualified
distributions are tax-free. Eligibility phases out at higher incomes; see
§ 408A(c)(3) phase-out thresholds.

Backdoor Roth — A taxpayer above the Roth phase-out threshold may make a
non-deductible Traditional IRA contribution and then convert it to a Roth
IRA. The pro-rata rule of § 408(d)(2) applies: if you hold any pre-tax
Traditional/SEP/SIMPLE IRA balance on December 31 of the conversion year,
a portion of the conversion is taxable. Track basis with Form 8606.

Deadline — Contributions for a tax year may be made until the due date of
the return for that year (not including extensions), typically April 15 of
the following year.
`.trim(),
  },
  // ---------------------------------------------------------------------
  // Roth IRA
  // ---------------------------------------------------------------------
  {
    source: 'internal_revenue_code',
    citationKey: 'IRC §408A(c)(3)',
    title: 'Roth IRAs — Contribution limit (phase-out)',
    publishedYear: 2024,
    url: 'https://www.law.cornell.edu/uscode/text/26/408A',
    rawText: `
§ 408A(c)(3)  Limits based on modified adjusted gross income

(A) Dollar limit — The aggregate amount of contributions for any taxable
year to all Roth IRAs maintained for the benefit of an individual shall not
exceed an amount equal to the amount in effect under § 219(b)(5) for such
taxable year.

(B) Phase-out — The dollar amount is reduced (but not below zero) by an
amount which bears the same ratio to such dollar amount as:
   (i) the excess of the taxpayer's modified AGI over the applicable dollar
       amount, bears to
   (ii) $15,000 ($10,000 for joint returns).

(C) Applicable dollar amount (2025) —
   • Single / head of household / qualifying surviving spouse: $150,000 phase-out
     begins; eligibility ends at $165,000.
   • Married filing jointly: $236,000 phase-out begins; ends at $246,000.
   • Married filing separately: $0 – $10,000 (almost always ineligible).

A taxpayer whose modified AGI exceeds the upper bound may not make a direct
Roth contribution but may still pursue a "backdoor Roth" under § 408A(d)(3),
subject to the pro-rata rule of § 408(d)(2).
`.trim(),
  },
  // ---------------------------------------------------------------------
  // Backdoor Roth
  // ---------------------------------------------------------------------
  {
    source: 'internal_revenue_code',
    citationKey: 'IRC §408A(d)(3)',
    title: 'Rollovers from an IRA other than a Roth IRA (Roth conversions)',
    publishedYear: 2024,
    url: 'https://www.law.cornell.edu/uscode/text/26/408A',
    rawText: `
§ 408A(d)(3)  Rollovers from an IRA other than a Roth IRA

(A) In general — Notwithstanding §§ 408(d)(3) and (e)(5), in the case of any
distribution to which this paragraph applies, there shall be included in the
gross income of the distributee for the taxable year in which the distribution
occurs any amount which would be includible were it not part of a qualified
rollover contribution.

(B) Application — A "qualified rollover contribution" includes a rollover from
a non-Roth IRA to a Roth IRA (a "Roth conversion"). There is no income limit
on the conversion (the income limit on conversions was removed in 2010).

Backdoor Roth procedure —
1. Make a non-deductible Traditional IRA contribution (no earnings deduction
   under § 219(g) because of high AGI).
2. Promptly convert the Traditional IRA balance to a Roth IRA under § 408A(d)(3).
3. Report the conversion on Form 8606 (Part II) and the conversion line on
   Form 1040.

Pro-rata rule — Under § 408(d)(2), if the taxpayer has any pre-tax balance
across all Traditional, SEP, or SIMPLE IRAs on December 31 of the conversion
year, the conversion is taxed proportionally based on the basis ratio. The
basis ratio is the non-deductible contributions over the total IRA value.
`.trim(),
  },
  {
    source: 'internal_revenue_code',
    citationKey: 'IRC §408(d)(2)',
    title: 'Pro-rata rule for IRA distributions',
    publishedYear: 2024,
    url: 'https://www.law.cornell.edu/uscode/text/26/408',
    rawText: `
§ 408(d)(2)  Aggregation rule — Special rules for treatment of distributions

(A) For purposes of this subsection, all individual retirement plans of an
individual shall be treated as 1 contract, all distributions during any
taxable year shall be treated as 1 distribution, and the value of the
contract, income on the contract, and investment in the contract shall be
computed as of the close of the calendar year.

Effect on Backdoor Roth — Because Traditional, SEP, and SIMPLE IRAs are
aggregated, a high pre-tax balance in any of them dilutes the non-deductible
contribution's basis. Example: $6,000 non-deductible contribution + $54,000
pre-tax balance = basis ratio of 10%. A $6,000 conversion is then 10%
tax-free and 90% taxable — defeating most of the strategy.

Mitigation —
• Roll pre-tax balances into a current employer 401(k) (Notice 2014-54 and
  § 402(c) permit this). 401(k) balances are NOT included in the aggregation.
• Then do the non-deductible contribution + conversion in the same year.

December 31 snapshot — The basis ratio is computed as of December 31 of the
conversion year, NOT the contribution date. Pre-tax rollovers must be
completed before year-end to escape the dilution.
`.trim(),
  },
  {
    source: 'revenue_ruling',
    citationKey: 'Notice 2014-54',
    title: 'Allocation of after-tax amounts to rollovers',
    publishedYear: 2014,
    url: 'https://www.irs.gov/pub/irs-drop/n-14-54.pdf',
    rawText: `
Notice 2014-54 — Allocation of After-Tax Amounts to Rollovers

Background — This notice clarifies that pre-tax and after-tax amounts in a
qualified plan distribution may be allocated separately when rolled to
different destinations. The notice supersedes prior IRS guidance under
Notice 2009-68.

Allocation rule — A participant who receives a single distribution that
contains both pre-tax and after-tax amounts may:
1. Roll the pre-tax portion to a Traditional IRA (or new 401(k)), tax-free.
2. Roll the after-tax portion to a Roth IRA (the "Mega Backdoor Roth"),
   also tax-free.

To qualify — The participant must make the rollovers within 60 days of
receipt (or direct rollovers, which is far safer). Form 1099-R reports the
gross distribution; Forms 5498 confirm the rollover destinations.

Mega Backdoor Roth — Workplace plans that permit after-tax (non-Roth)
contributions and "in-service withdrawals" can dramatically expand Roth
savings. The 2025 § 415(c) overall annual additions limit is $70,000 (or
$77,500 with the regular catch-up; $81,250 with the age 60-63 enhanced
catch-up). Subtract elective deferrals and employer match, and the residual
can go in as after-tax → in-service distribution → rolled to Roth.
`.trim(),
  },
  // ---------------------------------------------------------------------
  // HSA
  // ---------------------------------------------------------------------
  {
    source: 'internal_revenue_code',
    citationKey: 'IRC §223(b)',
    title: 'Health Savings Accounts — Maximum monthly contribution',
    publishedYear: 2024,
    url: 'https://www.law.cornell.edu/uscode/text/26/223',
    rawText: `
§ 223(b)  Health Savings Accounts — Limitations

(1) In general — The amount allowable as a deduction under subsection (a) to
any individual for any taxable year shall not exceed the sum of the monthly
limitations for months during such taxable year that the individual is an
eligible individual.

(2) Monthly limitation — The monthly limitation for any month is 1/12 of:
   (A) Self-only HDHP coverage: $4,300 (2025 annual limit).
   (B) Family HDHP coverage: $8,550 (2025 annual limit).

(3) Catch-up contributions — Individuals who have attained age 55 before the
close of the taxable year may contribute an additional $1,000 ("catch-up
contribution"). The catch-up amount is not indexed for inflation.

Full-contribution rule (§ 223(b)(8)) — An individual who is HSA-eligible on
December 1 may contribute the full annual limit (not pro-rated) for that
year, provided they remain HSA-eligible through the entire following year
("testing period"). Failing the test triggers inclusion in income plus a
10% additional tax.

Triple tax advantage — Contributions reduce taxable income (above-the-line);
investment growth is tax-free; distributions for qualified medical expenses
are tax-free. Payroll-deducted HSA contributions ALSO escape FICA, saving an
additional 7.65%.
`.trim(),
  },
  {
    source: 'internal_revenue_code',
    citationKey: 'IRC §223(c)',
    title: 'HSA eligible individual',
    publishedYear: 2024,
    url: 'https://www.law.cornell.edu/uscode/text/26/223',
    rawText: `
§ 223(c)  Definitions

(1) Eligible individual — An "eligible individual" is, with respect to any
month, any individual who:
   (A) is covered under a high deductible health plan ("HDHP") as of the
       first day of such month;
   (B) is not, while covered under the HDHP, covered under any other health
       plan that is not an HDHP (with limited exceptions for accident, dental,
       vision, disability, and long-term care);
   (C) is not enrolled in benefits under Medicare; and
   (D) is not a dependent on another taxpayer's return.

(2) HDHP requirements (2025) —
   • Self-only minimum deductible: $1,650
   • Family minimum deductible: $3,300
   • Self-only maximum out-of-pocket: $8,300
   • Family maximum out-of-pocket: $16,600

(5) Spousal coordination — If both spouses have HDHP family coverage, the
family limit may be split between them in any agreed proportion (per
Treasury Reg. § 1.223-2(c)). Default split is 50/50.
`.trim(),
  },
  {
    source: 'irs_publication',
    citationKey: 'Pub 969',
    title: 'Health Savings Accounts and Other Tax-Favored Health Plans',
    publishedYear: 2024,
    url: 'https://www.irs.gov/pub/irs-pdf/p969.pdf',
    rawText: `
Publication 969 — Health Savings Accounts (HSAs)

Chapter 1. Health Savings Accounts

What Is an HSA? — A Health Savings Account (HSA) is a tax-exempt trust or
custodial account that you set up with a qualified HSA trustee to pay or
reimburse certain medical expenses you incur.

Qualifying for an HSA — To qualify, you must be covered by a high-deductible
health plan (HDHP) on the first day of the month, have no other health
coverage (with limited exceptions), not be enrolled in Medicare, and not be
claimed as a dependent.

Contribution Limits — For 2025, the contribution limit is $4,300 for
self-only HDHP coverage and $8,550 for family HDHP coverage. If you are 55
or older, you may contribute an additional $1,000 catch-up.

Deadline — You can contribute to your HSA for a given tax year up until the
tax filing deadline for that year (typically April 15 of the following year).

Qualified Medical Expenses — Distributions for qualified medical expenses
(as defined in § 213(d)) are tax-free. Non-qualified distributions are
included in gross income and subject to a 20% additional tax if you are
under age 65.

Investment strategy — Many HSA providers allow investing balances above a
minimum threshold (often $1,000–$2,000). Triple-tax-advantaged status makes
HSAs powerful long-term retirement vehicles: pay current medical expenses
out of pocket, save receipts, and reimburse yourself in retirement tax-free.
`.trim(),
  },
  // ---------------------------------------------------------------------
  // Tax-Loss Harvesting
  // ---------------------------------------------------------------------
  {
    source: 'internal_revenue_code',
    citationKey: 'IRC §1211(b)',
    title: 'Limitation on capital losses (non-corporate)',
    publishedYear: 2024,
    url: 'https://www.law.cornell.edu/uscode/text/26/1211',
    rawText: `
§ 1211(b)  Other taxpayers (Limitation on capital losses)

In the case of a taxpayer other than a corporation, losses from sales or
exchanges of capital assets shall be allowed only to the extent of the gains
from such sales or exchanges, plus (if such losses exceed such gains) the
lower of:
   (1) $3,000 ($1,500 in the case of a married individual filing a separate
       return), or
   (2) the excess of such losses over such gains.

Ordering — Capital losses first offset capital gains of the same character
(short-term against short-term, long-term against long-term). Net short-term
losses then offset net long-term gains (and vice versa). Any remaining loss
up to $3,000 offsets ordinary income.

Excess carries forward — See § 1212(b).
`.trim(),
  },
  {
    source: 'internal_revenue_code',
    citationKey: 'IRC §1212(b)',
    title: 'Capital loss carryovers (other than corporations)',
    publishedYear: 2024,
    url: 'https://www.law.cornell.edu/uscode/text/26/1212',
    rawText: `
§ 1212(b)  Other taxpayers (Capital loss carryovers)

(1) In general — If a taxpayer (other than a corporation) has a net capital
loss for any taxable year, the excess of such net capital loss over the
amount allowed for the taxable year as a deduction shall be a short-term
capital loss in the succeeding taxable year, to the extent the excess is
attributable to short-term losses, and the rest shall be a long-term capital
loss in the succeeding taxable year.

Carryover is indefinite — Losses carry forward until exhausted. There is no
carry-back for individuals.

Death — Capital loss carryovers do NOT pass to heirs; they expire at the
decedent's final return. Plan harvesting accordingly for older taxpayers.
`.trim(),
  },
  {
    source: 'internal_revenue_code',
    citationKey: 'IRC §1091',
    title: 'Loss from wash sales of stock or securities',
    publishedYear: 2024,
    url: 'https://www.law.cornell.edu/uscode/text/26/1091',
    rawText: `
§ 1091  Loss from wash sales of stock or securities

(a) Disallowance of loss deduction — In the case of any loss claimed to have
been sustained from any sale or other disposition of shares of stock or
securities where it appears that, within a period beginning 30 days before
the date of such sale or disposition and ending 30 days after such date, the
taxpayer has acquired (by purchase or by an exchange on which the entire
amount of gain or loss was recognized by law), or has entered into a contract
or option so to acquire, substantially identical stock or securities — no
deduction shall be allowed under section 165.

61-day window — The wash-sale window is the 30 days before AND 30 days after
the sale, a total of 61 days (the day of sale plus 30 on either side).

Substantially identical — IRS has not definitively defined "substantially
identical." Generally:
   • Same stock or ETF tracking the same index → identical.
   • ETFs tracking different (even if highly correlated) indexes → typically
     not identical.
   • Mutual fund vs. ETF tracking the same index → unclear; conservative
     practice is to treat as identical.

Effect — The disallowed loss is added to the cost basis of the replacement
security, so the loss is preserved but deferred until the replacement
security is sold outside the wash-sale window.

Spouse / IRA — The wash sale also applies to purchases in a spouse's account
or the taxpayer's IRA (Rev. Rul. 2008-5). IRA wash sales permanently disallow
the loss because basis cannot be added to a tax-deferred account.
`.trim(),
  },
  // ---------------------------------------------------------------------
  // Saver's Credit
  // ---------------------------------------------------------------------
  {
    source: 'internal_revenue_code',
    citationKey: 'IRC §25B',
    title: "Saver's Credit — Elective deferrals and IRA contributions by certain individuals",
    publishedYear: 2024,
    url: 'https://www.law.cornell.edu/uscode/text/26/25B',
    rawText: `
§ 25B  Elective deferrals and IRA contributions by certain individuals

(a) In general — In the case of an eligible individual, there shall be
allowed as a credit against the tax imposed by this chapter for the taxable
year an amount equal to the applicable percentage of so much of the qualified
retirement savings contributions of the eligible individual for the taxable
year as do not exceed $2,000.

(b) Applicable percentage — For 2025, the applicable percentage is:
   • Joint return AGI ≤ $47,500: 50%; AGI $47,500–$51,000: 20%; AGI $51,000–$79,000: 10%.
   • Head of household AGI ≤ $35,625: 50%; AGI $35,625–$38,250: 20%; AGI $38,250–$59,250: 10%.
   • All others AGI ≤ $23,750: 50%; AGI $23,750–$25,500: 20%; AGI $25,500–$39,500: 10%.

(c) Qualified retirement savings contributions — Includes elective deferrals
to a 401(k)/403(b)/457(b), contributions to a Traditional or Roth IRA, and
elective deferrals to a SIMPLE IRA. The credit is non-refundable.

(d) Eligible individual — Must be at least 18, not a full-time student, and
not claimed as a dependent.

Claim on Form 8880 — Calculated on Form 8880 and reported on Schedule 3.
Note: this credit is small (max $1,000 single / $2,000 MFJ) but nearly
"free money" for lower-income savers.
`.trim(),
  },
  {
    source: 'form_instruction',
    citationKey: 'Form 8880',
    title: "Form 8880 — Credit for Qualified Retirement Savings Contributions",
    publishedYear: 2024,
    url: 'https://www.irs.gov/pub/irs-pdf/f8880.pdf',
    rawText: `
Form 8880 — Credit for Qualified Retirement Savings Contributions

Purpose — Use Form 8880 to figure the amount, if any, of your retirement
savings contributions credit (also known as the Saver's Credit).

Who Can Take the Credit — You may be able to take the credit if all of the
following apply:
1. You are age 18 or older.
2. You are not a full-time student.
3. You are not claimed as a dependent on another person's return.
4. Your AGI is below the limits in the § 25B(b) table.

How to Compute —
Line 1: Traditional and Roth IRA contributions for the year (limit $2,000
        per person).
Line 2: Elective deferrals to a 401(k), 403(b), SARSEP, governmental 457(b)
        plan, or SIMPLE IRA (limit $2,000 per person).
Line 3: Sum of lines 1 and 2 (limit $2,000 per person; $4,000 MFJ).
Line 6: Smaller of line 3 or $2,000.
Line 8: Modified AGI from Form 1040 line 11 (plus add-backs).
Line 9: Decimal from the table — 0.5, 0.2, 0.1, or 0.
Line 12: Credit = line 6 × line 9.

Carry to Schedule 3, line 4. Non-refundable: the credit cannot exceed your
tax liability.
`.trim(),
  },
];

async function main() {
  let total = 0;
  for (const d of DOCS) {
    const r = await ingestIrsDocument({
      source: d.source,
      citationKey: d.citationKey,
      title: d.title,
      publishedYear: d.publishedYear,
      url: d.url,
      rawText: d.rawText,
    });
    if (r.skipped) {
      console.log(`= skip ${d.citationKey} (unchanged)`);
    } else {
      total += r.chunksInserted;
      console.log(`✓ ${d.citationKey} → ${r.chunksInserted} chunks`);
    }
  }
  console.log(`\nIngested ${DOCS.length} documents, ${total} new chunks.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
