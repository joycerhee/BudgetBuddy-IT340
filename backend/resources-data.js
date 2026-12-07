'use strict';

/*
 * Curated list of cost-saving measures and loan/debt options.
 * The list ships with the code, so it is searched in memory through
 * GET /api/resources/search and nothing extra is stored in MongoDB.
 * General education only, not financial advice.
 */

module.exports = [
  // ---------- Cost-saving measures ----------
  {
    slug: 'cancel-subscriptions',
    kind: 'saving',
    category: 'Subscriptions',
    title: 'Cancel subscriptions you do not use',
    summary: 'Go through your bank statement for recurring charges (streaming, apps, gyms) and cancel the ones you have not used in the last month.',
    keywords: ['subscription', 'streaming', 'netflix', 'spotify', 'gym', 'membership', 'recurring', 'entertainment']
  },
  {
    slug: 'cook-at-home',
    kind: 'saving',
    category: 'Food',
    title: 'Cook at home and plan meals',
    summary: 'Restaurant and delivery meals usually cost several times more than the same meal made at home. Planning the week\'s meals before shopping also cuts impulse buys and wasted food.',
    keywords: ['food', 'dining', 'restaurant', 'delivery', 'takeout', 'groceries', 'meal prep']
  },
  {
    slug: 'store-brands',
    kind: 'saving',
    category: 'Groceries',
    title: 'Buy store brands and shop with a list',
    summary: 'Store-brand groceries and household items are usually cheaper than name brands for similar quality. A list helps you skip extras.',
    keywords: ['groceries', 'food', 'shopping', 'generic', 'store brand', 'household']
  },
  {
    slug: 'compare-insurance',
    kind: 'saving',
    category: 'Insurance',
    title: 'Compare car and renters insurance quotes',
    summary: 'Get quotes from a few insurers once a year and ask about discounts (good student, bundling, safe driving). Raising your deductible lowers the premium but means paying more if you file a claim.',
    keywords: ['insurance', 'car insurance', 'auto', 'renters', 'premium', 'transportation']
  },
  {
    slug: 'cheaper-phone-plan',
    kind: 'saving',
    category: 'Utilities',
    title: 'Switch to a cheaper phone plan',
    summary: 'Prepaid carriers that run on the major networks often cost much less than postpaid plans. Check how much data you actually use before choosing.',
    keywords: ['phone', 'cell', 'mobile', 'plan', 'utilities', 'bills', 'internet']
  },
  {
    slug: 'lower-energy-bills',
    kind: 'saving',
    category: 'Utilities',
    title: 'Lower your energy bills',
    summary: 'Adjust the thermostat a few degrees, switch to LED bulbs, and unplug devices you are not using. Many utilities also offer free energy audits or budget billing.',
    keywords: ['electric', 'energy', 'heating', 'utilities', 'bills', 'gas', 'power']
  },
  {
    slug: 'transit-carpool',
    kind: 'saving',
    category: 'Transportation',
    title: 'Use transit, carpool or bike',
    summary: 'Gas, parking and wear on your car add up. Student transit passes, carpooling and biking for short trips can cut transportation costs.',
    keywords: ['transportation', 'gas', 'fuel', 'parking', 'car', 'commute', 'transit', 'bus', 'train']
  },
  {
    slug: 'student-discounts',
    kind: 'saving',
    category: 'Shopping',
    title: 'Use student discounts',
    summary: 'Many software, streaming, transit and retail companies have student pricing. Always ask before you pay full price.',
    keywords: ['student', 'discount', 'shopping', 'software', 'streaming', 'entertainment']
  },
  {
    slug: 'pay-yourself-first',
    kind: 'saving',
    category: 'Savings',
    title: 'Pay yourself first with automatic savings',
    summary: 'Set up an automatic transfer to savings on payday, even a small amount. A small emergency fund keeps surprise costs from going on a credit card.',
    keywords: ['savings', 'emergency fund', 'automatic', 'budget']
  },
  {
    slug: 'benefits-programs',
    kind: 'saving',
    category: 'Assistance',
    title: 'Check if you qualify for assistance programs',
    summary: 'Government programs can help with food, energy bills, health care and more. USA.gov has a tool to find benefits you may qualify for.',
    keywords: ['assistance', 'benefits', 'food', 'snap', 'energy', 'help', 'government'],
    link: 'https://www.usa.gov/benefits'
  },

  // ---------- Loans and debt options ----------
  {
    slug: 'avalanche-snowball',
    kind: 'loan',
    category: 'Debt payoff',
    title: 'Pick a payoff strategy: avalanche or snowball',
    summary: 'Pay the minimum on every debt, then put any extra money toward one debt at a time. Avalanche targets the highest interest rate first and saves the most money. Snowball targets the smallest balance first for quick wins.',
    keywords: ['debt', 'payoff', 'avalanche', 'snowball', 'credit card', 'interest', 'strategy']
  },
  {
    slug: 'consolidation-loan',
    kind: 'loan',
    category: 'Consolidation',
    title: 'Debt consolidation loan',
    summary: 'A personal loan that pays off several debts so you have one fixed monthly payment. It only helps if the new interest rate is lower than what you pay now, so compare the APR and any origination fees.',
    keywords: ['consolidation', 'personal loan', 'credit card', 'debt', 'interest', 'loan', 'refinance']
  },
  {
    slug: 'balance-transfer',
    kind: 'loan',
    category: 'Credit cards',
    title: 'Balance transfer credit card',
    summary: 'Some cards offer a low or 0% intro APR on balances moved from another card. There is usually a transfer fee, and the rate jumps when the promotion ends, so it works best if you can pay the balance off before then.',
    keywords: ['balance transfer', 'credit card', '0%', 'apr', 'interest', 'debt']
  },
  {
    slug: 'credit-union-loan',
    kind: 'loan',
    category: 'Personal loans',
    title: 'Credit union personal loans',
    summary: 'Credit unions are member-owned and often offer lower rates and fees than banks or online lenders. Federal credit unions also have a legal cap on the interest rate they can charge.',
    keywords: ['credit union', 'personal loan', 'loan', 'low interest', 'bank'],
    link: 'https://mycreditunion.gov'
  },
  {
    slug: 'payday-alternative',
    kind: 'loan',
    category: 'Short-term loans',
    title: 'Payday alternative loans (PALs) from credit unions',
    summary: 'Many federal credit unions offer small, short-term loans designed as a cheaper alternative to payday loans, with capped fees and longer repayment.',
    keywords: ['payday', 'short term', 'small loan', 'emergency', 'credit union', 'cash'],
    link: 'https://mycreditunion.gov/life-events/consumer-loans/payday-loan-alternatives'
  },
  {
    slug: 'avoid-payday-loans',
    kind: 'loan',
    category: 'Warning',
    title: 'Avoid payday and title loans',
    summary: 'Payday and car title loans have very high fees that work out to extremely high APRs, and rolling them over can trap you in debt. Try a credit union, a payment plan, or a hardship program first.',
    keywords: ['payday', 'title loan', 'warning', 'predatory', 'short term', 'cash advance'],
    link: 'https://www.consumerfinance.gov/consumer-tools/payday-loans/'
  },
  {
    slug: 'income-driven-repayment',
    kind: 'loan',
    category: 'Student loans',
    title: 'Income-driven repayment for federal student loans',
    summary: 'Federal student loans have repayment plans that set your monthly payment based on your income and family size. Plans and rules change, so check the current options on StudentAid.gov.',
    keywords: ['student loan', 'federal', 'income driven', 'repayment', 'idr', 'education'],
    link: 'https://studentaid.gov'
  },
  {
    slug: 'student-loan-consolidation',
    kind: 'loan',
    category: 'Student loans',
    title: 'Federal Direct Consolidation Loan',
    summary: 'Combines multiple federal student loans into one loan with one servicer and one payment. It can make more loans eligible for certain repayment plans, but may restart some progress, so read the details first.',
    keywords: ['student loan', 'consolidation', 'federal', 'direct', 'education'],
    link: 'https://studentaid.gov'
  },
  {
    slug: 'student-loan-refinance',
    kind: 'loan',
    category: 'Student loans',
    title: 'Private student loan refinancing',
    summary: 'A private lender pays off your student loans with a new loan, possibly at a lower rate if you have good credit. Refinancing federal loans this way gives up federal benefits like income-driven repayment, so be careful.',
    keywords: ['student loan', 'refinance', 'private', 'interest', 'education']
  },
  {
    slug: 'credit-counseling',
    kind: 'loan',
    category: 'Counseling',
    title: 'Nonprofit credit counseling and debt management plans',
    summary: 'A nonprofit credit counselor reviews your budget for free or low cost and may set up a debt management plan, where they negotiate lower interest rates and you make one monthly payment.',
    keywords: ['credit counseling', 'nonprofit', 'debt management', 'help', 'debt', 'credit card'],
    link: 'https://www.nfcc.org'
  },
  {
    slug: 'hardship-programs',
    kind: 'loan',
    category: 'Lender options',
    title: 'Ask your lender about hardship programs',
    summary: 'If you are struggling to pay, call your lender or card issuer before you miss a payment. Many have hardship programs that can lower your rate or payment for a while, or waive late fees.',
    keywords: ['hardship', 'lender', 'lower interest', 'late fee', 'credit card', 'negotiate', 'debt']
  },
  {
    slug: 'ask-lower-rate',
    kind: 'loan',
    category: 'Credit cards',
    title: 'Ask for a lower interest rate',
    summary: 'If you have a history of on-time payments, call your card issuer and ask for a lower APR. It is a free phone call, and even a few points less saves money on a carried balance.',
    keywords: ['credit card', 'interest', 'apr', 'negotiate', 'lower rate', 'debt']
  }
];
