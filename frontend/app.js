(function () {
  var EXPENSE = ['Housing', 'Food', 'Transport', 'Entertainment', 'Utilities', 'Health', 'Shopping', 'Other'];
  var INCOME = ['Salary', 'Refund', 'Gift', 'Other'];
  var COLORS = {
    Housing: '#2563eb',
    Food: '#7c3aed',
    Transport: '#ea580c',
    Entertainment: '#059669',
    Utilities: '#0891b2',
    Health: '#db2777',
    Shopping: '#d97706',
    Other: '#64748b',
    Salary: '#059669',
    Refund: '#2563eb',
    Gift: '#7c3aed'
  };

  function api(path, options) {
    var opts = options || {};
    return fetch(path, {
      method: opts.method || 'GET',
      credentials: 'same-origin',
      headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
      body: opts.body ? JSON.stringify(opts.body) : undefined
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        return { ok: res.ok, status: res.status, data: data };
      });
    });
  }

  function money(cents) {
    return (Number(cents) / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
  }

  function monthNow() {
    var date = new Date();
    return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0');
  }

  function today() {
    var date = new Date();
    return monthNow() + '-' + String(date.getDate()).padStart(2, '0');
  }

  function requireUser() {
    return api('/api/me').then(function (res) {
      if (!res.ok) {
        window.location.replace('login.html');
        return new Promise(function () {});
      }
      var name = res.data.user.name;
      var nameEl = document.getElementById('user-name');
      if (nameEl) nameEl.textContent = name;
      var first = document.getElementById('first-name');
      if (first) first.textContent = name.split(' ')[0];
      var stored = sessionStorage.getItem('bb-notice');
      var box = document.getElementById('app-notice');
      if (stored && box) {
        box.textContent = stored;
        box.hidden = false;
        sessionStorage.removeItem('bb-notice');
      }
      var logout = document.getElementById('logout-link');
      if (logout) {
        logout.addEventListener('click', function (event) {
          event.preventDefault();
          api('/api/logout', { method: 'POST' }).finally(function () {
            window.location.replace('login.html');
          });
        });
      }
      document.body.style.visibility = 'visible';
      return res.data.user;
    }).catch(function () {
      var box = document.getElementById('page-error');
      if (box) {
        box.hidden = false;
        box.textContent = 'Could not reach BudgetBuddy. Refresh and try again.';
      }
      document.body.style.visibility = 'visible';
    });
  }

  function fillSelect(select, values, selected) {
    select.textContent = '';
    values.forEach(function (value) {
      var option = document.createElement('option');
      option.value = value;
      option.textContent = value;
      if (value === selected) option.selected = true;
      select.appendChild(option);
    });
  }

  function showError(id, message) {
    var box = document.getElementById(id);
    if (!box) return;
    box.hidden = !message;
    box.textContent = message || '';
  }

  /* On phones the menu is one sideways-scrolling row; start it at the current page. */
  function showCurrentNav() {
    var nav = document.querySelector('.sidebar nav');
    var here = nav && nav.querySelector('[aria-current="page"]');
    if (!here || nav.scrollWidth <= nav.clientWidth) return;
    nav.scrollLeft = here.offsetLeft - (nav.clientWidth - here.offsetWidth) / 2;
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', showCurrentNav);
  else showCurrentNav();

  window.BudgetBuddy = {
    api: api,
    money: money,
    monthNow: monthNow,
    today: today,
    requireUser: requireUser,
    fillSelect: fillSelect,
    showError: showError,
    EXPENSE: EXPENSE,
    INCOME: INCOME,
    COLORS: COLORS
  };
})();
