const STORAGE_KEYS = {
  session: "trackx_session",
  remember: "trackx_remembered_email",
  theme: "trackx_theme"
};

const appState = {
  user: null,
  transactions: [],
  notifications: [],
  assistantMessages: []
};

const CATEGORY_META = {
  Operations: {
    icon: "fa-solid fa-briefcase",
    accent: "is-indigo"
  },
  Marketing: {
    icon: "fa-solid fa-bullhorn",
    accent: "is-cyan"
  },
  Software: {
    icon: "fa-solid fa-laptop-code",
    accent: "is-violet"
  },
  Payroll: {
    icon: "fa-solid fa-users",
    accent: "is-amber"
  },
  "Client Payment": {
    icon: "fa-solid fa-handshake",
    accent: "is-emerald"
  }
};

let monthlyChart;
let transferChart;
let transactionRenderFrame = 0;
let revealObserver;

const currencyFormatter = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD"
});

const dateFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric"
});

const dateTimeFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit"
});

document.addEventListener("DOMContentLoaded", async () => {
  applySavedTheme();
  hideLoader();

  if (document.body.classList.contains("auth-body")) {
    initializeAuthPage();
  }

  if (document.body.classList.contains("dashboard-body")) {
    await initializeDashboard();
  }
});

function initializeAuthPage() {
  const loginForm = document.getElementById("loginForm");
  const signupForm = document.getElementById("signupForm");
  const authSwitchBtn = document.getElementById("authSwitchBtn");
  const authTitle = document.getElementById("authTitle");
  const authSubtitle = document.getElementById("authSubtitle");
  const loginEmail = document.getElementById("loginEmail");
  const rememberedEmail = localStorage.getItem(STORAGE_KEYS.remember);
  const session = readStorage(STORAGE_KEYS.session);

  if (session?.user?.id) {
    window.location.href = "dashboard.html";
    return;
  }

  if (rememberedEmail && loginEmail) {
    loginEmail.value = rememberedEmail;
    document.getElementById("rememberMe").checked = true;
  }

  let signupMode = false;

  authSwitchBtn.addEventListener("click", () => {
    signupMode = !signupMode;
    loginForm.classList.toggle("active", !signupMode);
    signupForm.classList.toggle("active", signupMode);
    authTitle.textContent = signupMode ? "Create your account" : "Welcome back";
    authSubtitle.textContent = signupMode
      ? "Start managing project expenses in minutes."
      : "Sign in to access your finance dashboard.";
    authSwitchBtn.textContent = signupMode
      ? "Already have an account? Login"
      : "Don't have an account? Sign up";
  });

  document.querySelectorAll(".toggle-password").forEach((button) => {
    button.addEventListener("click", () => togglePasswordVisibility(button));
  });

  loginForm.addEventListener("submit", handleLogin);
  signupForm.addEventListener("submit", handleSignup);
}

async function initializeDashboard() {
  const session = readStorage(STORAGE_KEYS.session);

  if (!session?.user?.id) {
    window.location.href = "index.html";
    return;
  }

  try {
    const data = await apiRequest(`/api/bootstrap?userId=${session.user.id}`);
    appState.user = data.user;
    appState.transactions = data.transactions;
    appState.notifications = data.notifications;
    setProfile(appState.user);
    setupDashboardEvents();
    setDefaultEntryDate();
    populateFilters();
    refreshDashboard();
  } catch (error) {
    localStorage.removeItem(STORAGE_KEYS.session);
    showToast("Session expired. Please log in again.", "error");
    setTimeout(() => {
      window.location.href = "index.html";
    }, 900);
  }
}

function setupDashboardEvents() {
  const form = document.getElementById("transactionForm");
  const searchInput = document.getElementById("searchInput");
  const monthFilter = document.getElementById("monthFilter");
  const yearFilter = document.getElementById("yearFilter");
  const downloadCsvBtn = document.getElementById("downloadCsvBtn");
  const logoutBtn = document.getElementById("logoutBtn");
  const themeToggle = document.getElementById("themeToggle");
  const notifyBtn = document.getElementById("headerNotifyBtn");
  const quickAddBtn = document.getElementById("quickAddBtn");
  const menuBtn = document.getElementById("menuBtn");
  const sidebar = document.getElementById("sidebar");
  const tableBody = document.getElementById("transactionTableBody");
  const rateUsForm = document.getElementById("rateUsForm");
  const feedbackChips = document.getElementById("feedbackChips");
  const assistantForm = document.getElementById("assistantForm");
  const assistantSuggestions = document.getElementById("assistantSuggestions");

  form.addEventListener("submit", handleTransactionSubmit);
  searchInput.addEventListener("input", scheduleTransactionRender);
  monthFilter.addEventListener("change", scheduleTransactionRender);
  yearFilter.addEventListener("change", scheduleTransactionRender);
  downloadCsvBtn.addEventListener("click", downloadCsv);
  logoutBtn.addEventListener("click", logoutUser);
  themeToggle.addEventListener("click", toggleTheme);
  notifyBtn.addEventListener("click", () => showToast("You have new financial alerts to review.", "info"));
  quickAddBtn.addEventListener("click", () => {
    document.getElementById("transactionForm").scrollIntoView({ behavior: "auto", block: "start" });
    document.getElementById("entryTitle").focus({ preventScroll: true });
  });
  menuBtn.addEventListener("click", () => sidebar.classList.toggle("open"));
  rateUsForm?.addEventListener("submit", handleRateUsSubmit);
  feedbackChips?.addEventListener("click", handleFeedbackChipToggle);
  assistantForm?.addEventListener("submit", handleAssistantSubmit);
  assistantSuggestions?.addEventListener("click", handleAssistantSuggestionClick);

  tableBody.addEventListener("click", async (event) => {
    const button = event.target.closest(".delete-btn");
    if (!button) {
      return;
    }

    await deleteTransaction(button.dataset.id);
  });

  document.querySelectorAll(".nav-link").forEach((link) => {
    link.addEventListener("click", (event) => {
      event.preventDefault();
      document.querySelectorAll(".nav-link").forEach((item) => item.classList.remove("active"));
      link.classList.add("active");
      sidebar.classList.remove("open");

      const targetSelector = link.getAttribute("href");
      if (!targetSelector || !targetSelector.startsWith("#")) {
        return;
      }

      const targetSection = document.querySelector(targetSelector);
      if (targetSection) {
        targetSection.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });
  });
}

async function handleLogin(event) {
  event.preventDefault();

  const email = document.getElementById("loginEmail").value.trim().toLowerCase();
  const password = document.getElementById("loginPassword").value.trim();
  const rememberMe = document.getElementById("rememberMe").checked;

  if (!validateEmail(email) || password.length < 6) {
    showToast("Enter a valid email and a password with at least 6 characters.", "error");
    return;
  }

  try {
    const data = await apiRequest("/api/login", {
      method: "POST",
      body: { email, password }
    });

    if (rememberMe) {
      localStorage.setItem(STORAGE_KEYS.remember, email);
    } else {
      localStorage.removeItem(STORAGE_KEYS.remember);
    }

    writeStorage(STORAGE_KEYS.session, { user: data.user });
    showToast("Login successful. Redirecting to dashboard...", "success");
    setTimeout(() => {
      window.location.href = "dashboard.html";
    }, 600);
  } catch (error) {
    showToast(error.message || "Login failed. Check your email and password.", "error");
  }
}

async function handleSignup(event) {
  event.preventDefault();

  const name = document.getElementById("signupName").value.trim();
  const email = document.getElementById("signupEmail").value.trim().toLowerCase();
  const password = document.getElementById("signupPassword").value.trim();

  if (name.length < 3) {
    showToast("Please enter a full name with at least 3 characters.", "error");
    return;
  }

  if (!validateEmail(email)) {
    showToast("Please enter a valid email address.", "error");
    return;
  }

  if (password.length < 6) {
    showToast("Password should be at least 6 characters long.", "error");
    return;
  }

  try {
    const data = await apiRequest("/api/signup", {
      method: "POST",
      body: { name, email, password }
    });

    writeStorage(STORAGE_KEYS.session, { user: data.user });
    localStorage.setItem(STORAGE_KEYS.remember, email);
    showToast("Account created successfully.", "success");
    setTimeout(() => {
      window.location.href = "dashboard.html";
    }, 600);
  } catch (error) {
    showToast(error.message || "Could not create account.", "error");
  }
}

async function handleTransactionSubmit(event) {
  event.preventDefault();

  const title = document.getElementById("entryTitle").value.trim();
  const amount = Number(document.getElementById("entryAmount").value);
  const type = document.getElementById("entryType").value;
  const category = document.getElementById("entryCategory").value;
  const date = document.getElementById("entryDate").value;
  const method = document.getElementById("entryMethod").value;
  const status = document.getElementById("entryStatus").value;

  if (!title || amount <= 0 || !date) {
    showToast("Please complete all fields with valid values.", "error");
    return;
  }

  try {
    const data = await apiRequest("/api/transactions", {
      method: "POST",
      body: {
        userId: appState.user.id,
        title,
        amount,
        type,
        category,
        date,
        method,
        status
      }
    });

    appState.transactions.unshift(normalizeTransaction(data.transaction));
    addNotificationFromTransaction(data.transaction, "created");
    event.target.reset();
    setDefaultEntryDate();
    populateFilters();
    refreshDashboard();
    showToast("Transaction saved successfully.", "success");
  } catch (error) {
    showToast(error.message || "Could not save the transaction.", "error");
  }
}

function refreshDashboard() {
  updateSummaryCards();
  renderInsightStrip();
  scheduleTransactionRender();
  renderNotifications();
  renderMonthlyChart();
  renderTransferChart();
  renderSummarySpotlight();
  renderBudgetProgress();
  renderActivityTimeline();
  renderHighlightsSection();
  renderAssistantQuickActions();
  refreshAssistantContext();
  renderCardsSection();
  renderBankAccountsSection();
  renderSettingsSection();
  setupDashboardAnimations();
}

function updateSummaryCards() {
  const income = sumByType(appState.transactions, "income");
  const expense = sumByType(appState.transactions, "expense");
  const balance = income - expense;
  const previousMonthData = calculatePreviousMonthData(appState.transactions);
  const currentMonthData = calculateCurrentMonthData(appState.transactions);

  animateCurrencyValue(document.getElementById("currentBalance"), balance);
  animateCurrencyValue(document.getElementById("totalIncome"), income);
  animateCurrencyValue(document.getElementById("totalExpense"), expense);
  document.getElementById("balanceChange").textContent = `${calculatePercentChange(
    previousMonthData.balance,
    currentMonthData.balance
  )} from last month`;
  document.getElementById("incomeChange").textContent = `${calculatePercentChange(
    previousMonthData.income,
    currentMonthData.income
  )} growth`;
  document.getElementById("expenseChange").textContent = `${calculatePercentChange(
    previousMonthData.expense,
    currentMonthData.expense
  )} change`;
}

function renderTransactions() {
  const body = document.getElementById("transactionTableBody");
  if (!body) {
    return;
  }

  const filtered = getFilteredTransactions();

  if (!filtered.length) {
    body.innerHTML = `
      <tr>
        <td colspan="6">
          ${renderEmptyState(
            "fa-solid fa-receipt",
            "No transactions match these filters",
            "Try another month or year, or add a new entry to bring this table to life."
          )}
        </td>
      </tr>
    `;
    return;
  }

  body.innerHTML = filtered
    .map(
      (item) => `
        <tr>
          <td>
            <div class="transaction-main">
              <strong>${escapeHtml(item.title)}</strong>
              <span>${escapeHtml(item.method)}</span>
            </div>
          </td>
          <td>${formatDate(item.date)}</td>
          <td>${item.type === "expense" ? "-" : "+"}${formatCurrency(item.amount)}</td>
          <td>${renderCategoryBadge(item.category)}</td>
          <td><span class="status-pill ${item.status.toLowerCase()}">${item.status}</span></td>
          <td><button type="button" class="delete-btn" data-id="${item.id}">Delete</button></td>
        </tr>
      `
    )
    .join("");
}

function scheduleTransactionRender() {
  if (transactionRenderFrame) {
    return;
  }

  transactionRenderFrame = window.requestAnimationFrame(() => {
    transactionRenderFrame = 0;
    renderTransactions();
  });
}

function renderNotifications() {
  const container = document.getElementById("notificationList");
  if (!container) {
    return;
  }

  if (!appState.notifications.length) {
    container.innerHTML = renderEmptyState(
      "fa-regular fa-bell-slash",
      "No alerts yet",
      "Transaction updates and feedback events will show up here."
    );
    return;
  }

  container.innerHTML = appState.notifications
    .slice(0, 6)
    .map(
      (item) => `
        <article class="notification-item">
          <strong>${escapeHtml(item.title)}</strong>
          <span>${escapeHtml(item.message)}</span>
          <span>${formatDateTime(item.createdAt)}</span>
        </article>
      `
    )
    .join("");
}

function renderInsightStrip() {
  const transactions = [...appState.transactions];
  const expenseItems = transactions.filter((item) => item.type === "expense");
  const totalExpense = expenseItems.reduce((total, item) => total + item.amount, 0);
  const totalIncome = sumByType(transactions, "income");
  const suggestedBudget = Math.max(totalIncome * 0.8, totalExpense || 1);
  const budgetUsage = suggestedBudget ? Math.min((totalExpense / suggestedBudget) * 100, 100) : 0;
  const weekSpend = calculateWeeklySpend(expenseItems);
  const topCategory = getTopExpenseCategory(expenseItems);
  const latestTransaction = [...transactions].sort((a, b) => new Date(b.date) - new Date(a.date))[0];

  setTextContent("budgetUsageValue", `${Math.round(budgetUsage)}%`);
  setTextContent(
    "budgetUsageCopy",
    totalExpense
      ? `${formatCurrency(totalExpense)} spent against a suggested cap of ${formatCurrency(suggestedBudget)}.`
      : "Start logging expenses to unlock budget guidance."
  );
  setTextContent("weeklySpendValue", formatCurrency(weekSpend));
  setTextContent(
    "weeklySpendCopy",
    weekSpend ? `${expenseItems.filter(isInCurrentWeek).length} expenses were recorded this week.` : "Nothing logged this week."
  );
  setTextContent("topCategoryValue", topCategory ? topCategory.name : "No category");
  setTextContent(
    "topCategoryCopy",
    topCategory ? `${formatCurrency(topCategory.total)} has been spent here so far.` : "Add transactions to reveal trends."
  );
  setTextContent("lastActivityValue", latestTransaction ? latestTransaction.title : "No activity");
  setTextContent(
    "lastActivityCopy",
    latestTransaction
      ? `${formatDate(latestTransaction.date)} • ${latestTransaction.type === "expense" ? "Expense" : "Income"} ${formatCurrency(latestTransaction.amount)}`
      : "Your latest financial move will appear here."
  );
}

function renderSummarySpotlight() {
  const container = document.getElementById("summarySpotlight");
  if (!container) {
    return;
  }

  const summary = buildSummaryInsight();

  container.innerHTML = `
    <article class="summary-spotlight__hero">
      <span class="summary-spotlight__eyebrow">Smart Summary</span>
      <h4>${escapeHtml(summary.title)}</h4>
      <p>${escapeHtml(summary.copy)}</p>
      <div class="summary-spotlight__stats">
        <div>
          <span>Current month</span>
          <strong>${escapeHtml(summary.primaryValue)}</strong>
        </div>
        <div>
          <span>Change</span>
          <strong>${escapeHtml(summary.secondaryValue)}</strong>
        </div>
      </div>
    </article>
    <div class="summary-spotlight__mini">
      <article class="highlight-stat">
        <span>Income coverage</span>
        <strong>${escapeHtml(summary.coverageLabel)}</strong>
      </article>
      <article class="highlight-stat">
        <span>Recent pace</span>
        <strong>${escapeHtml(summary.recentPace)}</strong>
      </article>
      <article class="highlight-stat">
        <span>Strongest channel</span>
        <strong>${escapeHtml(summary.channel)}</strong>
      </article>
    </div>
  `;
}

function renderBudgetProgress() {
  const container = document.getElementById("budgetList");
  if (!container) {
    return;
  }

  const budgets = calculateBudgetItems();

  if (!budgets.length) {
    container.innerHTML = renderEmptyState(
      "fa-solid fa-chart-line",
      "No budget data yet",
      "Expenses will automatically roll into category progress once you start tracking them."
    );
    return;
  }

  container.innerHTML = budgets
    .map(
      (item) => `
        <article class="budget-item">
          <div class="budget-item__top">
            <div class="category-badge ${item.accent}">
              <i class="${item.icon}"></i>
              <span>${escapeHtml(item.category)}</span>
            </div>
            <strong>${item.percent}%</strong>
          </div>
          <div class="budget-item__bar">
            <span style="width: ${Math.min(item.percent, 100)}%"></span>
          </div>
          <div class="budget-item__meta">
            <span>${formatCurrency(item.spent)} spent</span>
            <span>Cap ${formatCurrency(item.cap)}</span>
          </div>
        </article>
      `
    )
    .join("");
}

function renderActivityTimeline() {
  const container = document.getElementById("activityTimeline");
  if (!container) {
    return;
  }

  const items = buildActivityTimeline();

  if (!items.length) {
    container.innerHTML = renderEmptyState(
      "fa-regular fa-clock",
      "Timeline waiting for activity",
      "Saved transactions, feedback, and alerts will be turned into a live event feed."
    );
    return;
  }

  container.innerHTML = items
    .map(
      (item) => `
        <article class="timeline-item">
          <div class="timeline-item__icon ${item.tone}">
            <i class="${item.icon}"></i>
          </div>
          <div class="timeline-item__content">
            <strong>${escapeHtml(item.title)}</strong>
            <p>${escapeHtml(item.copy)}</p>
            <span>${escapeHtml(item.time)}</span>
          </div>
        </article>
      `
    )
    .join("");
}

function renderHighlightsSection() {
  const container = document.getElementById("highlightsGrid");
  if (!container) {
    return;
  }

  const currentMonth = calculateCurrentMonthData(appState.transactions);
  const theme = document.body.classList.contains("dark-theme") ? "Dark mode" : "Light mode";
  const recentTransactions = getFilteredTransactions().slice(0, 3).length;

  container.innerHTML = `
    <article class="highlight-card">
      <span>Workspace</span>
      <strong>${escapeHtml(appState.user?.name || "TrackX User")}'s board</strong>
      <p>Your finance workspace is tuned for quick reviews and fast entry.</p>
    </article>
    <article class="highlight-card">
      <span>Current rhythm</span>
      <strong>${formatCurrency(currentMonth.expense)}</strong>
      <p>Spent this month across ${recentTransactions || 0} recently surfaced transactions.</p>
    </article>
    <article class="highlight-card">
      <span>Appearance</span>
      <strong>${theme}</strong>
      <p>The dashboard styling stays in sync with your saved display preference.</p>
    </article>
    <article class="highlight-card">
      <span>Export ready</span>
      <strong>${appState.transactions.length} total entries</strong>
      <p>Everything in your current workspace can be filtered and downloaded anytime.</p>
    </article>
  `;
}

function renderCardsSection() {
  const container = document.getElementById("cardsGrid");
  if (!container) {
    return;
  }

  const cardTransferTotal = appState.transactions
    .filter((item) => item.method === "Card Transfer")
    .reduce((total, item) => total + item.amount, 0);

  const cards = [
    {
      label: "Operations Card",
      number: "**** 3814",
      limit: "$12,000",
      usage: formatCurrency(cardTransferTotal),
      theme: "is-indigo"
    },
    {
      label: "Marketing Card",
      number: "**** 2049",
      limit: "$8,500",
      usage: formatCurrency(cardTransferTotal * 0.42),
      theme: "is-cyan"
    }
  ];

  container.innerHTML = cards
    .map(
      (card) => `
        <article class="summary-card ${card.theme}">
          <span class="summary-card__eyebrow">${card.label}</span>
          <strong>${card.number}</strong>
          <p>Monthly card usage: ${card.usage}</p>
          <span>Spending limit ${card.limit}</span>
        </article>
      `
    )
    .join("");
}

function renderBankAccountsSection() {
  const container = document.getElementById("bankAccountsList");
  if (!container) {
    return;
  }

  const income = sumByType(appState.transactions, "income");
  const expense = sumByType(appState.transactions, "expense");
  const balance = income - expense;

  const accounts = [
    {
      title: "Primary Business Account",
      subtitle: "Main operating balance",
      amount: formatCurrency(balance)
    },
    {
      title: "Incoming Payments",
      subtitle: "Cleared client receipts",
      amount: formatCurrency(income)
    },
    {
      title: "Outgoing Payments",
      subtitle: "Processed project expenses",
      amount: formatCurrency(expense)
    }
  ];

  container.innerHTML = accounts
    .map(
      (account) => `
        <article class="account-row">
          <div>
            <strong>${account.title}</strong>
            <span>${account.subtitle}</span>
          </div>
          <b>${account.amount}</b>
        </article>
      `
    )
    .join("");
}

function renderSettingsSection() {
  const container = document.getElementById("settingsGrid");
  if (!container) {
    return;
  }

  const theme = document.body.classList.contains("dark-theme") ? "Dark" : "Light";
  const transactionCount = appState.transactions.length;

  container.innerHTML = `
    <article class="setting-card">
      <span>Account</span>
      <strong>${escapeHtml(appState.user?.name || "TrackX User")}</strong>
      <p>${escapeHtml(appState.user?.email || "No email available")}</p>
    </article>
    <article class="setting-card">
      <span>Theme</span>
      <strong>${theme} mode</strong>
      <p>Use the moon button in the header to switch appearance.</p>
    </article>
    <article class="setting-card">
      <span>Data</span>
      <strong>${transactionCount} tracked transactions</strong>
      <p>Export the current filtered list anytime from the transactions panel.</p>
    </article>
  `;
}

function renderAssistantQuickActions() {
  const container = document.getElementById("assistantQuickActions");
  if (!container) {
    return;
  }

  const suggestions = getAssistantSuggestionCards();

  container.innerHTML = suggestions
    .map(
      (item) => `
        <article class="summary-card ${item.tone}">
          <span class="summary-card__eyebrow">${escapeHtml(item.label)}</span>
          <strong>${escapeHtml(item.title)}</strong>
          <p>${escapeHtml(item.copy)}</p>
        </article>
      `
    )
    .join("");
}

function refreshAssistantContext() {
  if (!appState.assistantMessages.length) {
    appState.assistantMessages = [buildAssistantWelcomeMessage()];
  } else {
    const existingWelcomeIndex = appState.assistantMessages.findIndex((item) => item.id === "assistant-welcome");
    if (existingWelcomeIndex >= 0) {
      appState.assistantMessages[existingWelcomeIndex] = buildAssistantWelcomeMessage();
    }
  }

  renderAssistantConversation();
}

function buildAssistantWelcomeMessage() {
  const summary = buildSummaryInsight();
  return {
    id: "assistant-welcome",
    role: "assistant",
    text: `I'm watching your finance workspace. ${summary.title} ${summary.copy} Ask me about cash flow, categories, weekly spend, or what action to take next.`
  };
}

function renderAssistantConversation() {
  const container = document.getElementById("assistantChat");
  if (!container) {
    return;
  }

  container.innerHTML = appState.assistantMessages
    .map(
      (message) => `
        <article class="assistant-message assistant-message--${message.role}">
          <span class="assistant-message__role">${message.role === "assistant" ? "TrackX AI" : "You"}</span>
          <p>${escapeHtml(message.text)}</p>
        </article>
      `
    )
    .join("");

  container.scrollTop = container.scrollHeight;
}

function handleAssistantSuggestionClick(event) {
  const button = event.target.closest(".assistant-chip");
  if (!button) {
    return;
  }

  const input = document.getElementById("assistantInput");
  if (input) {
    input.value = button.textContent.trim();
    input.focus();
  }
}

function handleAssistantSubmit(event) {
  event.preventDefault();

  const input = document.getElementById("assistantInput");
  const prompt = input?.value.trim();

  if (!prompt) {
    showToast("Ask a question so the assistant has something to work with.", "error");
    return;
  }

  appState.assistantMessages.push({
    id: `user-${Date.now()}`,
    role: "user",
    text: prompt
  });

  const reply = buildAssistantReply(prompt);

  appState.assistantMessages.push({
    id: `assistant-${Date.now() + 1}`,
    role: "assistant",
    text: reply
  });

  renderAssistantConversation();
  input.value = "";
}

function buildAssistantReply(prompt) {
  const query = prompt.toLowerCase();
  const currentMonth = calculateCurrentMonthData(appState.transactions);
  const previousMonth = calculatePreviousMonthData(appState.transactions);
  const expenseItems = appState.transactions.filter((item) => item.type === "expense");
  const topCategory = getTopExpenseCategory(expenseItems);
  const strongestChannel = getStrongestMethod(appState.transactions);
  const weeklySpend = calculateWeeklySpend(expenseItems);
  const recentTransactions = [...appState.transactions].sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 3);

  if (!appState.transactions.length) {
    return "You do not have transaction data yet, so my best next step is to log a few income and expense entries. Once those exist, I can flag trends, category risk, and cash flow changes.";
  }

  if (query.includes("cash flow") || query.includes("balance") || query.includes("month")) {
    return `This month you brought in ${formatCurrency(currentMonth.income)} and spent ${formatCurrency(currentMonth.expense)}, leaving a balance of ${formatCurrency(currentMonth.balance)}. Compared with last month, expense movement is ${calculatePercentChange(previousMonth.expense, currentMonth.expense)}.`;
  }

  if (query.includes("category") || query.includes("attention") || query.includes("budget")) {
    return topCategory
      ? `${topCategory.name} needs the closest watch right now because it leads your expense mix at ${formatCurrency(topCategory.total)}. If you want to cool spending quickly, review the most recent ${topCategory.name} entries first.`
      : "No expense category stands out yet because there is not enough spending data to compare.";
  }

  if (query.includes("next") || query.includes("do") || query.includes("action") || query.includes("recommend")) {
    const lastExpense = recentTransactions.find((item) => item.type === "expense");
    if (currentMonth.balance < 0) {
      return `My recommendation is to slow discretionary spending immediately because this month is currently negative at ${formatCurrency(currentMonth.balance)}. Start with ${lastExpense ? `${lastExpense.title} in ${lastExpense.category}` : "your latest expense"} and confirm whether it should repeat.`;
    }

    return `Your balance is still positive, so the next best action is to protect that margin. Weekly spend is ${formatCurrency(weeklySpend)}, and ${strongestChannel} is your heaviest payment channel, so I'd review that channel and set a soft cap for ${topCategory?.name || "your top expense category"}.`;
  }

  if (query.includes("week")) {
    return `This week's expense pace is ${formatCurrency(weeklySpend)}. That gives you a quick read on whether current spending is calm or accelerating before month-end closes in.`;
  }

  if (query.includes("recent") || query.includes("latest")) {
    return recentTransactions.length
      ? `Your latest activity is ${recentTransactions.map((item) => `${item.title} on ${formatDate(item.date)}`).join(", ")}.`
      : "I don't see recent activity yet.";
  }

  return `Here is the short read: balance ${formatCurrency(currentMonth.balance)}, weekly spend ${formatCurrency(weeklySpend)}, strongest payment channel ${strongestChannel}${topCategory ? `, and your top expense category is ${topCategory.name}` : ""}. Ask me about cash flow, category risk, weekly spend, or what action to take next for a more targeted answer.`;
}

function getAssistantSuggestionCards() {
  const currentMonth = calculateCurrentMonthData(appState.transactions);
  const topCategory = getTopExpenseCategory(appState.transactions.filter((item) => item.type === "expense"));
  const strongestChannel = getStrongestMethod(appState.transactions);

  return [
    {
      label: "Cash Flow",
      title: currentMonth.balance >= 0 ? "Monthly balance is in control" : "Monthly balance needs attention",
      copy: `Current month balance: ${formatCurrency(currentMonth.balance)}.`,
      tone: "is-indigo"
    },
    {
      label: "Budget Watch",
      title: topCategory ? `${topCategory.name} is your largest expense lane` : "Waiting for expense patterns",
      copy: topCategory
        ? `${formatCurrency(topCategory.total)} spent here so far.`
        : "Add more expense data to unlock category watchlists.",
      tone: "is-cyan"
    },
    {
      label: "Payments",
      title: `${strongestChannel} is the dominant transfer method`,
      copy: "Use this to spot where approvals or controls may matter most.",
      tone: "is-indigo"
    },
    {
      label: "Coach Prompt",
      title: "Ask what action to take next",
      copy: "The assistant can turn your current numbers into a simple recommendation.",
      tone: "is-cyan"
    }
  ];
}

function buildSummaryInsight() {
  const currentMonth = calculateCurrentMonthData(appState.transactions);
  const previousMonth = calculatePreviousMonthData(appState.transactions);
  const topCategory = getTopExpenseCategory(appState.transactions.filter((item) => item.type === "expense"));
  const strongestChannel = getStrongestMethod(appState.transactions);
  const expenseChange = calculatePercentChange(previousMonth.expense, currentMonth.expense);
  const coverage = currentMonth.expense ? `${Math.max((currentMonth.income / currentMonth.expense) * 100, 0).toFixed(0)}%` : "0%";
  const recentPace = calculateWeeklySpend(appState.transactions.filter((item) => item.type === "expense"));

  if (!appState.transactions.length) {
    return {
      title: "Your command center is ready for live finance data.",
      copy: "Once you add transactions, TrackX will turn them into trends, budget guidance, and activity insights.",
      primaryValue: "$0.00",
      secondaryValue: "0%",
      coverageLabel: "0%",
      recentPace: "$0.00",
      channel: "No channel yet"
    };
  }

  return {
    title: topCategory
      ? `${topCategory.name} is leading this month's project spend.`
      : "Project activity is starting to take shape.",
    copy: topCategory
      ? `${formatCurrency(topCategory.total)} has gone into ${topCategory.name}, while expenses moved ${expenseChange} versus last month.`
      : "TrackX will identify where your money is moving fastest as more transactions come in.",
    primaryValue: formatCurrency(currentMonth.expense),
    secondaryValue: expenseChange,
    coverageLabel: coverage,
    recentPace: formatCurrency(recentPace),
    channel: strongestChannel
  };
}

function handleFeedbackChipToggle(event) {
  const chip = event.target.closest(".feedback-chip");
  if (!chip) {
    return;
  }

  chip.classList.toggle("active");
}

function handleRateUsSubmit(event) {
  event.preventDefault();

  const selectedRating = document.querySelector('input[name="rating"]:checked')?.value;
  const activeChips = [...document.querySelectorAll(".feedback-chip.active")].map((chip) => chip.textContent.trim());
  const message = document.getElementById("feedbackMessage")?.value.trim() || "";

  if (!selectedRating) {
    showToast("Please choose a star rating first.", "error");
    return;
  }

  showToast(
    `Thanks for the ${selectedRating}-star feedback${activeChips.length ? ` on ${activeChips.join(", ")}` : ""}.`,
    "success"
  );

  appState.notifications.unshift({
    id: `feedback-${Date.now()}`,
    title: "New feedback received",
    message: message || `Rated TrackX ${selectedRating} stars.`,
    createdAt: new Date().toISOString()
  });
  renderNotifications();

  event.target.reset();
  document.querySelectorAll(".feedback-chip.active").forEach((chip) => chip.classList.remove("active"));
}

function renderMonthlyChart() {
  const canvas = document.getElementById("monthlyChart");
  if (!canvas) {
    return;
  }

  const incomeData = Array(12).fill(0);
  const expenseData = Array(12).fill(0);

  appState.transactions.forEach((item) => {
    const monthIndex = new Date(item.date).getMonth();
    if (item.type === "income") {
      incomeData[monthIndex] += item.amount;
    } else {
      expenseData[monthIndex] += item.amount;
    }
  });

  if (monthlyChart) {
    monthlyChart.data.datasets[0].data = incomeData;
    monthlyChart.data.datasets[1].data = expenseData;
    monthlyChart.options = getChartOptions(false);
    monthlyChart.update("none");
    return;
  }

  monthlyChart = new Chart(canvas, {
    type: "bar",
    data: {
      labels: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
      datasets: [
        {
          label: "Income",
          data: incomeData,
          borderRadius: 10,
          backgroundColor: "rgba(79, 70, 229, 0.85)"
        },
        {
          label: "Expense",
          data: expenseData,
          borderRadius: 10,
          backgroundColor: "rgba(249, 115, 22, 0.85)"
        }
      ]
    },
    options: getChartOptions(false)
  });
}

function renderTransferChart() {
  const canvas = document.getElementById("transferChart");
  if (!canvas) {
    return;
  }

  const methodTotals = {
    "Card Transfer": 0,
    "Bank Transfer": 0,
    "Wallet Transfer": 0
  };

  appState.transactions.forEach((item) => {
    if (methodTotals[item.method] !== undefined) {
      methodTotals[item.method] += item.amount;
    }
  });

  if (transferChart) {
    transferChart.data.datasets[0].data = Object.values(methodTotals);
    transferChart.options = getChartOptions(true);
    transferChart.update("none");
    return;
  }

  transferChart = new Chart(canvas, {
    type: "doughnut",
    data: {
      labels: Object.keys(methodTotals),
      datasets: [
        {
          data: Object.values(methodTotals),
          borderWidth: 0,
          backgroundColor: ["#4f46e5", "#06b6d4", "#f97316"]
        }
      ]
    },
    options: getChartOptions(true)
  });
}

function getChartOptions(isDonut) {
  const darkTheme = document.body.classList.contains("dark-theme");
  const tickColor = darkTheme ? "#cbd5e1" : "#64748b";

  return {
    responsive: true,
    maintainAspectRatio: false,
    cutout: isDonut ? "66%" : 0,
    animation: {
      duration: 0
    },
    plugins: {
      legend: {
        position: "bottom",
        labels: {
          color: tickColor,
          usePointStyle: true,
          padding: 18
        }
      }
    },
    scales: isDonut
      ? {}
      : {
          x: {
            ticks: { color: tickColor },
            grid: { display: false }
          },
          y: {
            ticks: { color: tickColor },
            grid: { color: darkTheme ? "rgba(148, 163, 184, 0.1)" : "rgba(148, 163, 184, 0.16)" }
          }
        }
  };
}

function populateFilters() {
  const monthFilter = document.getElementById("monthFilter");
  const yearFilter = document.getElementById("yearFilter");

  if (!monthFilter || !yearFilter) {
    return;
  }

  const years = [...new Set(appState.transactions.map((item) => new Date(item.date).getFullYear()))].sort();
  const months = [
    { value: "01", label: "January" },
    { value: "02", label: "February" },
    { value: "03", label: "March" },
    { value: "04", label: "April" },
    { value: "05", label: "May" },
    { value: "06", label: "June" },
    { value: "07", label: "July" },
    { value: "08", label: "August" },
    { value: "09", label: "September" },
    { value: "10", label: "October" },
    { value: "11", label: "November" },
    { value: "12", label: "December" }
  ];

  const selectedMonth = monthFilter.value || "all";
  const selectedYear = yearFilter.value || "all";

  monthFilter.innerHTML = `<option value="all">All Months</option>`;
  yearFilter.innerHTML = `<option value="all">All Years</option>`;

  months.forEach((month) => {
    monthFilter.insertAdjacentHTML("beforeend", `<option value="${month.value}">${month.label}</option>`);
  });

  years.forEach((year) => {
    yearFilter.insertAdjacentHTML("beforeend", `<option value="${year}">${year}</option>`);
  });

  monthFilter.value = selectedMonth;
  yearFilter.value = selectedYear;
}

async function deleteTransaction(transactionId) {
  try {
    await apiRequest(`/api/transactions/${transactionId}?userId=${appState.user.id}`, {
      method: "DELETE"
    });

    const deletedItem = appState.transactions.find((item) => String(item.id) === String(transactionId));
    appState.transactions = appState.transactions.filter((item) => String(item.id) !== String(transactionId));
    if (deletedItem) {
      addNotificationFromTransaction(deletedItem, "deleted");
    }
    populateFilters();
    refreshDashboard();
    showToast("Transaction deleted.", "success");
  } catch (error) {
    showToast(error.message || "Could not delete the transaction.", "error");
  }
}

function downloadCsv() {
  const transactions = getFilteredTransactions();

  if (!transactions.length) {
    showToast("There is no transaction data to export.", "error");
    return;
  }

  const headers = ["Title", "Date", "Amount", "Type", "Category", "Method", "Status"];
  const rows = transactions.map((item) => [
    item.title,
    item.date,
    item.amount,
    item.type,
    item.category,
    item.method,
    item.status
  ]);

  const csvContent = [headers, ...rows]
    .map((row) => row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(","))
    .join("\n");

  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "trackx-transactions.csv";
  link.click();
  URL.revokeObjectURL(url);
  showToast("CSV download started.", "info");
}

function toggleTheme() {
  const isDark = document.body.classList.toggle("dark-theme");
  localStorage.setItem(STORAGE_KEYS.theme, isDark ? "dark" : "light");
  renderMonthlyChart();
  renderTransferChart();
}

function applySavedTheme() {
  const theme = localStorage.getItem(STORAGE_KEYS.theme);
  if (theme === "dark") {
    document.body.classList.add("dark-theme");
  }
}

function logoutUser() {
  localStorage.removeItem(STORAGE_KEYS.session);
  showToast("Logged out successfully.", "success");
  setTimeout(() => {
    window.location.href = "index.html";
  }, 500);
}

function setProfile(user) {
  const profileName = document.getElementById("profileName");
  const profileAvatar = document.getElementById("profileAvatar");
  profileName.textContent = user?.name || "TrackX User";
  profileAvatar.src = createAvatarDataUrl(user?.name || "TrackX User");
}

function setupDashboardAnimations() {
  const revealTargets = document.querySelectorAll(
    ".topbar, .metric-card, .panel, .insight-card, .summary-card, .setting-card, .account-row, .notification-item, .budget-item, .timeline-item, .highlight-card"
  );

  if (!("IntersectionObserver" in window)) {
    revealTargets.forEach((element) => element.classList.add("is-visible"));
    return;
  }

  revealObserver?.disconnect();
  revealObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) {
          return;
        }

        entry.target.classList.add("is-visible");
        revealObserver.unobserve(entry.target);
      });
    },
    {
      threshold: 0.12,
      rootMargin: "0px 0px -40px 0px"
    }
  );

  revealTargets.forEach((element, index) => {
    element.style.setProperty("--reveal-delay", `${Math.min(index * 45, 280)}ms`);
    revealObserver.observe(element);
  });
}

function animateCurrencyValue(element, nextValue) {
  if (!element) {
    return;
  }

  const safeValue = Number(nextValue) || 0;
  const previousValue = Number(element.dataset.value || 0);

  if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const duration = 550;
    const startTime = performance.now();

    const step = (currentTime) => {
      const progress = Math.min((currentTime - startTime) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      const currentValue = previousValue + (safeValue - previousValue) * eased;
      element.textContent = formatCurrency(currentValue);

      if (progress < 1) {
        window.requestAnimationFrame(step);
      } else {
        element.textContent = formatCurrency(safeValue);
      }
    };

    window.requestAnimationFrame(step);
  } else {
    element.textContent = formatCurrency(safeValue);
  }

  element.dataset.value = String(safeValue);
}

function togglePasswordVisibility(button) {
  const input = document.getElementById(button.dataset.target);
  const icon = button.querySelector("i");
  const isPassword = input.type === "password";
  input.type = isPassword ? "text" : "password";
  icon.className = isPassword ? "fa-regular fa-eye-slash" : "fa-regular fa-eye";
}

function setDefaultEntryDate() {
  const dateField = document.getElementById("entryDate");
  if (dateField) {
    dateField.value = new Date().toISOString().split("T")[0];
  }
}

function addNotificationFromTransaction(transaction, action) {
  const actionText = action === "deleted" ? "removed" : "saved";
  const amountLabel = formatCurrency(transaction.amount);
  const typeLabel = transaction.type === "expense" ? "expense" : "income";

  appState.notifications.unshift({
    id: `local-${Date.now()}`,
    title: `Transaction ${action === "deleted" ? "deleted" : "added"}`,
    message: `${transaction.title} (${typeLabel}) was ${actionText} for ${amountLabel}.`,
    createdAt: new Date().toISOString()
  });
}

function calculateWeeklySpend(expenseItems) {
  return expenseItems.filter(isInCurrentWeek).reduce((total, item) => total + item.amount, 0);
}

function isInCurrentWeek(item) {
  const target = new Date(item.date);
  const now = new Date();
  const startOfWeek = new Date(now);
  startOfWeek.setHours(0, 0, 0, 0);
  startOfWeek.setDate(now.getDate() - now.getDay());
  const endOfWeek = new Date(startOfWeek);
  endOfWeek.setDate(startOfWeek.getDate() + 7);
  return target >= startOfWeek && target < endOfWeek;
}

function getTopExpenseCategory(expenseItems) {
  const totals = expenseItems.reduce((accumulator, item) => {
    accumulator[item.category] = (accumulator[item.category] || 0) + item.amount;
    return accumulator;
  }, {});

  const [name, total] = Object.entries(totals).sort((a, b) => b[1] - a[1])[0] || [];
  return name ? { name, total } : null;
}

function calculateBudgetItems() {
  const expenseTotals = appState.transactions
    .filter((item) => item.type === "expense")
    .reduce((accumulator, item) => {
      accumulator[item.category] = (accumulator[item.category] || 0) + item.amount;
      return accumulator;
    }, {});

  const maxSpent = Math.max(...Object.values(expenseTotals), 0);

  return Object.entries(expenseTotals)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([category, spent]) => {
      const cap = Math.max(spent * 1.25, maxSpent * 1.05, 1000);
      const percent = Math.round((spent / cap) * 100);
      const meta = CATEGORY_META[category] || {
        icon: "fa-solid fa-tag",
        accent: "is-indigo"
      };

      return {
        category,
        spent,
        cap,
        percent,
        icon: meta.icon,
        accent: meta.accent
      };
    });
}

function buildActivityTimeline() {
  const transactionEvents = [...appState.transactions]
    .sort((a, b) => new Date(b.date) - new Date(a.date))
    .slice(0, 5)
    .map((item) => ({
      timeValue: new Date(item.date).getTime(),
      icon: item.type === "expense" ? "fa-solid fa-arrow-trend-down" : "fa-solid fa-arrow-trend-up",
      tone: item.type === "expense" ? "is-expense" : "is-income",
      title: `${item.type === "expense" ? "Expense" : "Income"} recorded`,
      copy: `${item.title} in ${item.category} for ${formatCurrency(item.amount)} via ${item.method}.`,
      time: formatDate(item.date)
    }));

  const notificationEvents = [...appState.notifications].slice(0, 4).map((item) => ({
    timeValue: new Date(item.createdAt).getTime(),
    icon: "fa-regular fa-bell",
    tone: "is-neutral",
    title: item.title,
    copy: item.message,
    time: formatDateTime(item.createdAt)
  }));

  return [...transactionEvents, ...notificationEvents]
    .sort((a, b) => b.timeValue - a.timeValue)
    .slice(0, 7);
}

function getStrongestMethod(transactions) {
  const totals = transactions.reduce((accumulator, item) => {
    accumulator[item.method] = (accumulator[item.method] || 0) + item.amount;
    return accumulator;
  }, {});

  const [method] = Object.entries(totals).sort((a, b) => b[1] - a[1])[0] || [];
  return method || "No channel yet";
}

function renderCategoryBadge(category) {
  const meta = CATEGORY_META[category] || {
    icon: "fa-solid fa-tag",
    accent: "is-indigo"
  };

  return `
    <span class="category-badge ${meta.accent}">
      <i class="${meta.icon}"></i>
      <span>${escapeHtml(category)}</span>
    </span>
  `;
}

function renderEmptyState(icon, title, copy) {
  return `
    <article class="empty-state">
      <div class="empty-state__icon">
        <i class="${icon}"></i>
      </div>
      <strong>${escapeHtml(title)}</strong>
      <p>${escapeHtml(copy)}</p>
    </article>
  `;
}

function setTextContent(id, value) {
  const element = document.getElementById(id);
  if (element) {
    element.textContent = value;
  }
}

function getFilteredTransactions() {
  const searchTerm = document.getElementById("searchInput")?.value.trim().toLowerCase() || "";
  const monthFilter = document.getElementById("monthFilter")?.value || "all";
  const yearFilter = document.getElementById("yearFilter")?.value || "all";

  return [...appState.transactions]
    .filter((item) => {
      const entryDate = new Date(item.date);
      const itemMonth = String(entryDate.getMonth() + 1).padStart(2, "0");
      const itemYear = String(entryDate.getFullYear());
      const matchesSearch =
        item.title.toLowerCase().includes(searchTerm) ||
        item.category.toLowerCase().includes(searchTerm) ||
        item.method.toLowerCase().includes(searchTerm);
      const matchesMonth = monthFilter === "all" || itemMonth === monthFilter;
      const matchesYear = yearFilter === "all" || itemYear === yearFilter;

      return matchesSearch && matchesMonth && matchesYear;
    })
    .sort((a, b) => new Date(b.date) - new Date(a.date));
}

async function apiRequest(url, options = {}) {
  const fetchOptions = {
    method: options.method || "GET",
    headers: {
      "Content-Type": "application/json"
    }
  };

  if (options.body) {
    fetchOptions.body = JSON.stringify(options.body);
  }

  let response;

  try {
    response = await fetch(url, fetchOptions);
  } catch (error) {
    throw new Error("Cannot reach the backend. Start the server with `node server.js` and open `http://localhost:3100`.");
  }

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || "Request failed");
  }

  return data;
}

function normalizeTransaction(item) {
  return {
    ...item,
    amount: Number(item.amount)
  };
}

function showToast(message, type = "info") {
  const container = document.getElementById("toastContainer");
  if (!container) {
    return;
  }

  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  toast.textContent = message;
  container.appendChild(toast);

  setTimeout(() => {
    toast.remove();
  }, 3200);
}

function hideLoader() {
  const loader = document.getElementById("pageLoader");
  if (!loader) {
    return;
  }

  window.setTimeout(() => {
    loader.classList.add("hidden");
  }, 250);
}

function calculateCurrentMonthData(transactions) {
  const now = new Date();
  const currentMonth = now.getMonth();
  const currentYear = now.getFullYear();
  const result = { income: 0, expense: 0, balance: 0 };

  transactions.forEach((item) => {
    const date = new Date(item.date);
    if (date.getMonth() === currentMonth && date.getFullYear() === currentYear) {
      if (item.type === "income") {
        result.income += item.amount;
      } else {
        result.expense += item.amount;
      }
    }
  });

  result.balance = result.income - result.expense;
  return result;
}

function calculatePreviousMonthData(transactions) {
  const now = new Date();
  const previous = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const result = { income: 0, expense: 0, balance: 0 };

  transactions.forEach((item) => {
    const date = new Date(item.date);
    if (date.getMonth() === previous.getMonth() && date.getFullYear() === previous.getFullYear()) {
      if (item.type === "income") {
        result.income += item.amount;
      } else {
        result.expense += item.amount;
      }
    }
  });

  result.balance = result.income - result.expense;
  return result;
}

function calculatePercentChange(previous, current) {
  if (previous === 0 && current === 0) {
    return "0%";
  }

  if (previous === 0) {
    return "100%";
  }

  const change = ((current - previous) / previous) * 100;
  const prefix = change > 0 ? "+" : "";
  return `${prefix}${change.toFixed(1)}%`;
}
//calculation//
function sumByType(transactions, type) {
  return transactions
    .filter((item) => item.type === type)
    .reduce((total, item) => total + Number(item.amount), 0);
}

function formatCurrency(value) {
  return currencyFormatter.format(Number(value));
}

function formatDate(dateValue) {
  return dateFormatter.format(new Date(dateValue));
}

function formatDateTime(dateValue) {
  return dateTimeFormatter.format(new Date(dateValue));
}

function validateEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function readStorage(key) {
  const value = localStorage.getItem(key);
  try {
    return value ? JSON.parse(value) : null;
  } catch (error) {
    return null;
  }
}

function writeStorage(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function createAvatarDataUrl(name) {
  const initials = name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="80" height="80" viewBox="0 0 80 80">
      <rect width="80" height="80" rx="40" fill="#4f46e5"></rect>
      <text x="50%" y="53%" text-anchor="middle" fill="#ffffff" font-family="Poppins, Arial, sans-serif" font-size="28" font-weight="600">${initials}</text>
    </svg>
  `;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
