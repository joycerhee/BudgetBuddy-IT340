'use strict';

/*
 * Debt analysis and curated cost-reduction tips.
 * A rule-based algorithm: it measures how much debt the user has compared with
 * their income, and when the debt level is high it picks tips that match the
 * user's own debts and spending.
 */

/* Spending categories a person can usually cut. These match the expense
 * categories in ledger.js. */
const DISCRETIONARY = ['Food', 'Entertainment', 'Shopping', 'Transport'];

const SEARCH_FOR = {
  Food: 'food',
  Entertainment: 'entertainment',
  Shopping: 'shopping',
  Transport: 'transportation',
  Utilities: 'utilities'
};

function round2(n) {
  return Math.round(n * 100) / 100;
}

function money(n) {
  return '$' + round2(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/*
 * input = {
 *   monthlyIncome:   average monthly income,
 *   monthlyExpenses: average monthly expenses,
 *   byCategory:      { categoryName: average monthly spending },
 *   debts:           [{ name, type, balance, interestRate, minimumPayment }]
 * }
 */
function analyze(input) {
  const monthlyIncome = input.monthlyIncome || 0;
  const monthlyExpenses = input.monthlyExpenses || 0;
  const byCategory = input.byCategory || {};
  const debts = input.debts || [];

  const totalDebt = debts.reduce(function (s, d) { return s + d.balance; }, 0);
  const totalMinimum = debts.reduce(function (s, d) { return s + d.minimumPayment; }, 0);
  const monthlyInterest = debts.reduce(function (s, d) { return s + d.balance * d.interestRate / 100 / 12; }, 0);

  // Debt-to-income: share of monthly income that goes to minimum debt payments.
  const debtToIncome = monthlyIncome > 0 ? totalMinimum / monthlyIncome : null;
  // Total debt compared with a year of income.
  const debtToAnnualIncome = monthlyIncome > 0 ? totalDebt / (monthlyIncome * 12) : null;
  const cashFlow = monthlyIncome - monthlyExpenses;

  let level;
  if (totalDebt === 0) {
    level = 'none';
  } else if (
    monthlyIncome === 0 ||
    debtToIncome >= 0.36 ||
    debtToAnnualIncome >= 0.5 ||
    cashFlow < 0
  ) {
    level = 'high';
  } else if (debtToIncome >= 0.2 || debtToAnnualIncome >= 0.25) {
    level = 'moderate';
  } else {
    level = 'low';
  }

  const metrics = {
    totalDebt: round2(totalDebt),
    totalMinimumPayments: round2(totalMinimum),
    monthlyInterest: round2(monthlyInterest),
    monthlyIncome: round2(monthlyIncome),
    monthlyExpenses: round2(monthlyExpenses),
    cashFlow: round2(cashFlow),
    debtToIncome: debtToIncome === null ? null : round2(debtToIncome * 100),
    debtToAnnualIncome: debtToAnnualIncome === null ? null : round2(debtToAnnualIncome * 100)
  };

  const tips = [];
  if (level === 'high' || level === 'moderate') {
    // 1. Spending more than earning.
    if (cashFlow < 0) {
      tips.push({
        id: 'overspending',
        title: 'You are spending more than you earn',
        detail: 'On average you spend ' + money(-cashFlow) + ' more than you bring in each month. That gap usually ends up on a credit card, so closing it comes first.',
        monthlySavings: null,
        search: 'budget'
      });
    }

    // 2. Payoff order (avalanche: highest interest rate first).
    const sorted = debts.slice().sort(function (a, b) { return b.interestRate - a.interestRate; });
    if (sorted.length >= 2) {
      const top = sorted[0];
      tips.push({
        id: 'avalanche',
        title: 'Pay off ' + top.name + ' first',
        detail: top.name + ' has your highest interest rate (' + top.interestRate + '% APR). Keep paying the minimum on everything else and put any extra money here. This is the avalanche method, and it saves the most in interest.',
        monthlySavings: null,
        search: 'avalanche'
      });
    } else if (sorted.length === 1 && sorted[0].interestRate > 0) {
      const only = sorted[0];
      tips.push({
        id: 'pay-extra',
        title: 'Pay more than the minimum on ' + only.name,
        detail: 'At ' + only.interestRate + '% APR, ' + only.name + ' costs about ' + money(only.balance * only.interestRate / 100 / 12) + ' a month in interest. Every extra dollar goes straight to the balance.',
        monthlySavings: null,
        search: 'debt payoff'
      });
    }

    // 3. High-interest credit card debt.
    const cards = debts.filter(function (d) { return d.type === 'Credit card' && d.interestRate >= 15; });
    if (cards.length) {
      const cardBalance = cards.reduce(function (s, d) { return s + d.balance; }, 0);
      tips.push({
        id: 'card-interest',
        title: 'Lower the interest on your credit cards',
        detail: 'You have ' + money(cardBalance) + ' on credit cards at 15% APR or more. A balance transfer card, a consolidation loan at a lower rate, or simply calling to ask for a lower APR could cut what you pay in interest.',
        monthlySavings: null,
        search: 'credit card'
      });
    }

    // 4. Student loans.
    if (debts.some(function (d) { return d.type === 'Student loan'; })) {
      tips.push({
        id: 'student-loans',
        title: 'Look at student loan repayment options',
        detail: 'Federal student loans have income-driven repayment plans that can lower your monthly payment. Check StudentAid.gov before considering private refinancing, which gives up federal protections.',
        monthlySavings: null,
        search: 'student loan'
      });
    }

    // 5. Biggest discretionary spending category: suggest a 20% cut.
    const flexible = Object.keys(byCategory)
      .filter(function (c) { return DISCRETIONARY.indexOf(c) !== -1 && byCategory[c] > 0; })
      .sort(function (a, b) { return byCategory[b] - byCategory[a]; });
    if (flexible.length) {
      const cat = flexible[0];
      const save = round2(byCategory[cat] * 0.2);
      tips.push({
        id: 'cut-' + cat.toLowerCase(),
        title: 'Cut ' + cat + ' spending by 20%',
        detail: cat + ' is your biggest flexible expense at about ' + money(byCategory[cat]) + ' a month. Cutting it by 20% frees about ' + money(save) + ' a month to put toward your debt.',
        monthlySavings: save,
        search: SEARCH_FOR[cat] || cat.toLowerCase()
      });
    }

    // 6. Very high debt load: professional help.
    if (level === 'high' && (monthlyIncome === 0 || debtToIncome >= 0.5)) {
      tips.push({
        id: 'counseling',
        title: 'Talk to a nonprofit credit counselor',
        detail: 'Your minimum payments take up a very large share of your income. A nonprofit credit counselor can review your budget for free or low cost and may set up a debt management plan with lower rates.',
        monthlySavings: null,
        search: 'credit counseling'
      });
    }

    // 7. Always useful when debt is high.
    if (level === 'high') {
      tips.push({
        id: 'hardship',
        title: 'Call your lenders before you fall behind',
        detail: 'Many lenders and card issuers have hardship programs that lower your rate or payment for a while or waive late fees. Ask before you miss a payment.',
        monthlySavings: null,
        search: 'hardship'
      });
    }
  }

  return { level: level, metrics: metrics, tips: tips.slice(0, 6) };
}

module.exports = { analyze };
