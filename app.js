const API_KEY = 'b798a0f33756b43679201aeb9a221750'; 
const BASE_URL = 'https://v3.football.api-sports.io';

// Persistent Storage Configurations
let userSelections = JSON.parse(localStorage.getItem('deWisePredictions')) || {};
let settledTrends = JSON.parse(localStorage.getItem('deWiseSettledTrends')) || [];
let unreadNotificationsLog = JSON.parse(localStorage.getItem('deWiseUnreadNotifs')) || [];

let masterFixturesArray = []; 
let currentActiveFilter = 'all';
let isSignUpMode = false;
let loggedInUser = localStorage.getItem('deWiseActiveUser') || null;
let simulationInterval = null;
let matchStateTrackerCache = {};

const CATEGORY_MAP = {
  "EPL": "EPL", "Premier League": "EPL",
  "La Liga": "La Liga", "Primera Division": "La Liga",
  "Serie A": "Serie A", "Bundesliga": "Bundesliga",
  "Ligue 1": "Ligue 1", 
  "UEFA Champions League": "UCL", "UEFA Europa League": "UCL",
  "Nigeria Professional Football League": "NPFL", "NPFL": "NPFL",
  "Friendly": "International", "International Friendlies": "International"
};

function switchActiveView(targetViewId) {
  document.querySelectorAll(".app-view").forEach(view => view.classList.remove("active"));
  document.querySelectorAll(".bottom-nav .nav-item").forEach(nav => nav.classList.remove("active"));
  
  const targetView = document.getElementById(targetViewId);
  if (targetView) targetView.classList.add("active");

  const activeNav = document.querySelector(`.bottom-nav .nav-item[data-target="${targetViewId}"]`);
  if (activeNav) activeNav.classList.add("active");

  if(targetViewId === "view-trends") { renderTrends(); }
  document.getElementById("notification-dropdown").classList.remove("open");
}

function applyUserHeaderGreeting() {
  const greetingBox = document.getElementById("app-greeting");
  if (loggedInUser) greetingBox.innerHTML = `Hi ${loggedInUser} 👋`;
  else greetingBox.innerHTML = `⚡ DE-WISE <span class="accent-text">PRORES</span>`;
  syncProfileUIBox();
}

function syncProfileUIBox() {
  const loggedOutBox = document.getElementById("logged-out-box");
  const loggedInBox = document.getElementById("logged-in-box");
  if (loggedInUser) {
    loggedOutBox.style.display = "none"; loggedInBox.style.display = "block";
  } else {
    loggedOutBox.style.display = "block"; loggedInBox.style.display = "none";
  }
}

// 1. IMPROVED ALERTS TRIGGER: Manages UI Counter State Arrays
function triggerActionNotification(title, message, matchId, homeTeam, awayTeam) {
  const container = document.getElementById("live-toast-anchor-container");
  if(!container) return;

  const isDuplicate = unreadNotificationsLog.some(n => n.title === title && n.message === message);
  if (isDuplicate) return;

  const uniqueId = Date.now();
  unreadNotificationsLog.unshift({ 
    id: uniqueId, matchId, homeTeam, awayTeam, title, message, 
    time: new Date().toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'}) 
  });
  
  localStorage.setItem('deWiseUnreadNotifs', JSON.stringify(unreadNotificationsLog));
  updateNotificationBellUI();

  const card = document.createElement("div");
  card.className = "toast-card";
  card.innerHTML = `
    <div style="flex: 1; text-align: left;">
      <strong style="color: var(--success-green); font-size:0.8rem; display:block; margin-bottom:2px;">${title}</strong>
      <span style="font-size:0.75rem; color:#fff; display:block; line-height:1.3;">${message}</span>
    </div>
    <span style="font-size:0.7rem; color: var(--success-green); background: rgba(0, 255, 102, 0.1); padding:5px 9px; border-radius:6px; font-weight:bold;">View ➔</span>
  `;

  container.appendChild(card);
  if (navigator.vibrate) navigator.vibrate([100, 50, 100]);
  setTimeout(() => { card.classList.add("show"); }, 50);

  card.addEventListener("click", () => {
    card.classList.remove("show");
    setTimeout(() => { card.remove(); }, 300);
    if(matchId) openLiveAnalyticsCenter(matchId, homeTeam, awayTeam);
  });

  setTimeout(() => {
    if (card.parentNode) {
      card.classList.remove("show");
      setTimeout(() => { card.remove(); }, 300);
    }
  }, 7000);
}

// 2. RE-ENGINEERED UNREAD DOT COUNTER PERSISTENCE LOGIC
function updateNotificationBellUI() {
  const countBadge = document.getElementById("notif-count");
  if(countBadge) {
    const totalUnread = unreadNotificationsLog.length;
    countBadge.innerText = totalUnread;
    countBadge.style.display = totalUnread === 0 ? "none" : "flex";
  }

  const logBody = document.getElementById("notification-history-log");
  if(!logBody) return;

  if(unreadNotificationsLog.length === 0) {
    logBody.innerHTML = `<p style="color: var(--text-muted); font-size: 0.8rem; text-align: center; padding: 20px;">No match timeline events recorded yet.</p>`;
    return;
  }

  logBody.innerHTML = "";
  unreadNotificationsLog.forEach(item => {
    const row = document.createElement("div");
    row.className = "notif-history-row";
    row.style.borderLeft = "3px solid var(--success-green)";
    row.innerHTML = `
      <strong style="color: #fff;">${item.title}</strong>
      <p style="color: var(--text-muted); margin-top:2px; font-size:0.75rem; line-height:1.4;">${item.message}</p>
      <span class="notif-time">${item.time} • Tap to open live tracker center</span>
    `;
    row.addEventListener("click", () => {
      document.getElementById("notification-dropdown").classList.remove("open");
      if(item.matchId) openLiveAnalyticsCenter(item.matchId, item.homeTeam, item.awayTeam);
    });
    logBody.appendChild(row);
  });
}

// Core Data Synchronization Flow
async function loadDataFeed() {
  const container = document.getElementById("match-container");
  try {
    const headers = { 'x-rapidapi-key': API_KEY, 'x-rapidapi-host': 'v3.football.api-sports.io' };
    let todayString = new Date().toISOString().split('T')[0];

    const [liveRes, schedRes] = await Promise.all([
      fetch(`${BASE_URL}/fixtures?live=all`, { method: 'GET', headers }),
      fetch(`${BASE_URL}/fixtures?date=${todayString}`, { method: 'GET', headers })
    ]);

    if (!liveRes.ok || !schedRes.ok) throw new Error("Stream connection drop.");
const liveData = await liveRes.json();
    const schedData = await schedRes.json();
    let combinedRawFixtures = [...(liveData.response || []), ...(schedData.response || [])];

    const uniqueMap = new Map();
    combinedRawFixtures.forEach(item => uniqueMap.set(item.fixture.id, item));
    let normalizedFixtures = Array.from(uniqueMap.values());

    processLiveSettleEvaluations(normalizedFixtures);
    evaluateLiveMatchStateChanges(normalizedFixtures);

    masterFixturesArray = normalizedFixtures.map(item => {
      let originalLeague = item.league.name;
      let code = "International";

      if (CATEGORY_MAP[originalLeague]) { 
        code = CATEGORY_MAP[originalLeague]; 
      } else if (item.league.id === 10 || originalLeague.toLowerCase().includes("friendly")) {
        code = "International";
      } else if (item.league.country === "England") code = "EPL";
      else if (item.league.country === "Spain") code = "La Liga";
      else if (item.league.country === "Italy") code = "Serie A";
      else if (item.league.country === "Germany") code = "Bundesliga";
      else if (item.league.country === "France") code = "Ligue 1";
      else if (item.league.country === "Nigeria") code = "NPFL";

      let statusShort = item.fixture.status.short;
      let matchTimeString = "";

      if (statusShort === "NS") {
        matchTimeString = `⏱️ ${new Date(item.fixture.date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
      } else if (["1H", "2H", "HT", "ET", "P"].includes(statusShort)) {
        matchTimeString = `🔥 LIVE ${item.fixture.status.elapsed}' [${item.goals.home} - ${item.goals.away}]`;
      } else if (["FT", "AET", "PEN"].includes(statusShort)) {
        matchTimeString = `🏁 FT [${item.goals.home} - ${item.goals.away}]`;
      } else {
        matchTimeString = `Scheduled (${statusShort})`;
      }

      return {
        id: item.fixture.id, leagueCode: code, leagueNameRaw: originalLeague,
        league: `${getLeagueFlag(code)} ${originalLeague}`, date: matchTimeString,
        status: statusShort, homeName: item.teams.home.name, homeLogo: item.teams.home.logo,
        awayName: item.teams.away.name, awayLogo: item.teams.away.logo,
        goalsHome: item.goals.home, goalsAway: item.goals.away
      };
    });

    masterFixturesArray.sort((a, b) => {
      if (["1H", "2H", "HT"].includes(a.status) && !["1H", "2H", "HT"].includes(b.status)) return -1;
      if (!["1H", "2H", "HT"].includes(a.status) && ["1H", "2H", "HT"].includes(b.status)) return 1;
      return new Date(a.id) - new Date(b.id);
    });

    filterAndRenderMatches();
    renderActiveDashboardSlipTrack(); 
  } catch (error) {
    console.error(error);
    if(container) container.innerHTML = `<div class="loading-state" style="color: #ef4444;">❌ Server Pipeline Disruption.</div>`;
  }
}

// 3. GLOBAL BACKGROUND ENGINE AUDITOR: Checks ALL leagues before layout cuts apply
function evaluateLiveMatchStateChanges(freshFixtures) {
  freshFixtures.forEach(f => {
    const fid = f.fixture.id;
    const currentHomeGoals = f.goals.home ?? 0;
    const currentAwayGoals = f.goals.away ?? 0;
    const currentStatus = f.fixture.status.short;
    const homeName = f.teams.home.name;
    const awayName = f.teams.away.name;

    const priorState = matchStateTrackerCache[fid];

    if (priorState) {
      if (priorState.status === "NS" && ["1H", "LIVE", "2H"].includes(currentStatus)) {
        triggerActionNotification("⚽ Match Kick-off!", `${homeName} vs ${awayName} has started live!`, fid, homeName, awayName);
      }
      if (currentHomeGoals > priorState.homeGoals) {
        triggerActionNotification("🔥 GOAL Scored!", `${homeName} [${currentHomeGoals}] - ${currentAwayGoals} ${awayName}`, fid, homeName, awayName);
      } 
      if (currentAwayGoals > priorState.awayGoals) {
        triggerActionNotification("🔥 GOAL Scored!", `${homeName} ${currentHomeGoals} - [${currentAwayGoals}] ${awayName}`, fid, homeName, awayName);
      }
      if (priorState.status !== "FT" && ["FT", "AET", "PEN"].includes(currentStatus)) {
        triggerActionNotification("🏁 Full Time Whistle!", `${homeName} ${currentHomeGoals}-${currentAwayGoals} ${awayName} (Concluded)`, fid, homeName, awayName);
      }
    } else {
      if (currentStatus === "NS") {
        const matchTime = new Date(f.fixture.date).getTime();
        const timeDifferenceMinutes = (matchTime - Date.now()) / (1000 * 60);
        if (timeDifferenceMinutes > 0 && timeDifferenceMinutes <= 15) {
          triggerActionNotification("⏱️ Match Starting Soon", `${homeName} vs ${awayName} kicks off in less than 15 minutes.`, fid, homeName, awayName);
        }
      }
    }

 matchStateTrackerCache[fid] = { status: currentStatus, homeGoals: currentHomeGoals, awayGoals: currentAwayGoals };
  });
}

function getLeagueFlag(code) {
  switch(code) {
    case "EPL": return "🏴󠁧󠁢󠁥󠁮󠁧󠁿"; case "La Liga": return "🇪🇸"; case "Serie A": return "🇮🇹";
    case "Bundesliga": return "🇩🇪"; case "Ligue 1": return "🇫🇷"; case "NPFL": return "🇳🇬";
    case "UCL": return "🏆"; case "International": return "🌍"; default: return "🌍";
  }
}

function filterAndRenderMatches() {
  const container = document.getElementById("match-container");
  if(!container) return;
  container.innerHTML = "";

  let filteredMatches = [];
  const targetFilter = currentActiveFilter.trim();

  if (targetFilter === 'all') { 
    filteredMatches = masterFixturesArray; 
  } else if (targetFilter === "Insights") { 
    filteredMatches = masterFixturesArray.slice(0, 5); 
  } else if (targetFilter === "High Confidence") { 
    filteredMatches = masterFixturesArray.filter(m => ["EPL", "La Liga", "UCL"].includes(m.leagueCode)); 
  } else { 
    filteredMatches = masterFixturesArray.filter(m => {
      return m.leagueCode.toLowerCase() === targetFilter.toLowerCase() || 
             m.leagueNameRaw.toLowerCase().includes(targetFilter.toLowerCase()) ||
             (targetFilter === "UCL" && m.leagueNameRaw.toLowerCase().includes("champions league"));
    });
  }

  if (filteredMatches.length === 0) {
    container.innerHTML = `<div class="loading-state">No real-time active fixtures inside this category for today.</div>`;
    return;
  }

  filteredMatches.forEach(match => {
    const savedSelection = userSelections[match.id];
    const homeSelected = savedSelection && savedSelection.prediction === '1' ? 'selected' : '';
    const drawSelected = savedSelection && savedSelection.prediction === 'X' ? 'selected' : '';
    const awaySelected = savedSelection && savedSelection.prediction === '2' ? 'selected' : '';

    let pHome = 45, pAway = 30, pDraw = 25;
    if (match.status !== "NS") {
      if (match.goalsHome > match.goalsAway) { pHome = 75; pAway = 10; pDraw = 15; }
      else if (match.goalsAway > match.goalsHome) { pHome = 10; pAway = 75; pDraw = 15; }
    }

    const card = document.createElement("div");
    card.className = `match-card ${savedSelection ? 'has-active-bet' : ''}`;
    card.innerHTML = `
      <div class="match-info">${match.league} • ${match.date}</div>
      <div class="teams-container">
        <div class="team">
          <img src="${match.homeLogo}" class="team-badge" onerror="this.src='60208.png'">
          <div class="team-name">${match.homeName}</div>
        </div>
        <div class="vs-badge">${match.status === "NS" ? "VS" : `${match.goalsHome} - ${match.goalsAway}`}</div>
        <div class="team">
          <img src="${match.awayLogo}" class="team-badge" onerror="this.src='60208.png'">
          <div class="team-name">${match.awayName}</div>
        </div>
      </div>
      
      <button class="analytics-trigger-btn" data-id="${match.id}" data-home="${match.homeName}" data-away="${match.awayName}">📊 Open Live Stats & Tracker</button>

      <div class="prediction-section" style="margin-top: 14px;">
        <div class="probability-bar-wrapper">
          <div class="bar-home" style="width: ${pHome}%">${pHome}%</div>
          <div class="bar-draw" style="width: ${pDraw}%">${pDraw}%</div>
          <div class="bar-away" style="width: ${pAway}%">${pAway}%</div>
        </div>
      </div>

      <div class="selection-row">
        <button class="predict-btn ${homeSelected}" data-id="${match.id}" data-pick="1" data-league="${match.league}" data-home="${match.homeName}" data-homelogo="${match.homeLogo}" data-away="${match.awayName}" data-awaylogo="${match.awayLogo}">1</button>
        <button class="predict-btn ${drawSelected}" data-id="${match.id}" data-pick="X" data-league="${match.league}" data-home="${match.homeName}" data-homelogo="${match.homeLogo}" data-away="${match.awayName}" data-awaylogo="${match.awayLogo}">X</button>
        <button class="predict-btn ${awaySelected}" data-id="${match.id}" data-pick="2" data-league="${match.league}" data-home="${match.homeName}" data-homelogo="${match.homeLogo}" data-away="${match.awayName}" data-awaylogo="${match.awayLogo}">2</button>
      </div>
    `;
    container.appendChild(card);
  });

  container.querySelectorAll(".analytics-trigger-btn").forEach(btn => {
    btn.addEventListener("click", (e) => {
      openLiveAnalyticsCenter(e.currentTarget.getAttribute("data-id"), e.currentTarget.getAttribute("data-home"), e.currentTarget.getAttribute("data-away"));
    });
  });

  container.querySelectorAll('.predict-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const el = e.currentTarget;
      el.parentElement.querySelectorAll('.predict-btn').forEach(b => b.classList.remove('selected'));
      el.classList.add('selected');

      const fid = el.getAttribute('data-id');
      const pick = el.getAttribute('data-pick');
      const hName = el.getAttribute('data-home');
      const aName = el.getAttribute('data-away');

      userSelections[fid] = { 
        id: fid, match: `${hName} vs ${aName}`, prediction: pick,
        homeName: hName, awayName: aName, homeLogo: el.getAttribute('data-homelogo'), awayLogo: el.getAttribute('data-awaylogo'), league: el.getAttribute('data-league')
      };
      
      localStorage.setItem('deWisePredictions', JSON.stringify(userSelections));
      updateBetSlip(`${hName} vs ${aName}`, pick);
      renderActiveDashboardSlipTrack();
    });
  });
}

function renderActiveDashboardSlipTrack() {
  const displayBox = document.getElementById("active-submission-tracker");
  if(!displayBox) return;

  const activeKeys = Object.keys(userSelections);
  if(activeKeys.length === 0) {
    displayBox.innerHTML = `<p style="color: #64748b; font-size: 0.85rem; padding: 5px; text-align: center;">No active predictions processing in engine node.</p>`;
    return;
  }

  displayBox.innerHTML = `<h4 style="color:#00ff66; margin-bottom:10px; font-size:0.85rem;">📡 Live Submitted Engine Monitoring</h4>`;
  activeKeys.forEach(key => {
    const data = userSelections[key];
    const liveMatchData = masterFixturesArray.find(m => String(m.id) === String(key));
    const clockDisplay = liveMatchData ? liveMatchData.date : "Awaiting Kick-off";

    const liveRow = document.createElement("div");
    liveRow.className = "engine-track-row";
    liveRow.innerHTML = `
      <div style="text-align: left;">
        <span style="font-size:0.85rem; font-weight:bold; color:#fff;">${data.match}</span><br/>
        <span style="font-size:0.75rem; color:#64748b;">${clockDisplay}</span>
      </div>
      <div class="engine-pick-badge">PICK: ${data.prediction}</div>
    `;
    displayBox.appendChild(liveRow);
  });
}

function updateBetSlip(matchName, pick) {
  const slip = document.getElementById("bet-slip");
  const slipBody = document.getElementById("slip-body");
  if (!slip || !slipBody) return;

  slipBody.innerHTML = `
    <div class="slip-item-wrapper">
      <div class="slip-item">
        <div><strong>${matchName}</strong><br><span style="color:#94a3b8; font-size:0.8rem;">Selection Staged</span></div>
        <div style="color:#00ff66; font-weight:bold; align-self:center;">Pick: ${pick}</div>
      </div>
      <button class="submit-prediction-btn" id="submit-slip-btn">🚀 Submit Prediction to Engine</button>
    </div>
  `;
  slip.classList.add("active");
  document.getElementById("submit-slip-btn").addEventListener("click", () => {
    triggerActionNotification("Pipeline Synchronized", "Your match tracking nodes are active in the core grid.", null, null, null);
    slip.classList.remove("active");
    filterAndRenderMatches();
    renderActiveDashboardSlipTrack();
  });
}

function processLiveSettleEvaluations(apiFixtures) {
  let stateModified = false;
  apiFixtures.forEach(f => {
    if (userSelections[f.fixture.id] && ["FT", "AET", "PEN"].includes(f.fixture.status.short)) {
      const savedObj = userSelections[f.fixture.id];
      let actualOutcome = "X"; 
      if (f.goals.home > f.goals.away) actualOutcome = "1";
      if (f.goals.away > f.goals.home) actualOutcome = "2";

      settledTrends.unshift({
        id: f.fixture.id, league: savedObj.league, date: "Concluded Match",
        homeName: savedObj.homeName, homeLogo: savedObj.homeLogo, awayName: savedObj.awayName, awayLogo: savedObj.awayLogo,
        userPick: savedObj.prediction, actualResult: actualOutcome, scoreline: `${f.goals.home} - ${f.goals.away}`, status: (savedObj.prediction === actualOutcome) ? "WIN" : "LOST"
      });

      delete userSelections[f.fixture.id];
      stateModified = true;
    }
  });

  if (stateModified) {
    localStorage.setItem('deWisePredictions', JSON.stringify(userSelections));
    localStorage.setItem('deWiseSettledTrends', JSON.stringify(settledTrends));
    calculateDashboardMetrics();
    renderActiveDashboardSlipTrack();
  }
}

function calculateDashboardMetrics() {
  const totalBox = document.getElementById("dashboard-total-bets");
  const winRateBox = document.getElementById("dashboard-win-rate");
  const streakBox = document.getElementById("dashboard-streak-txt");
  if(!totalBox) return;

  const total = settledTrends.length;
  totalBox.innerText = total;

  if (total > 0) {
    const wins = settledTrends.filter(t => t.status === "WIN").length;
    winRateBox.innerText = `${((wins / total) * 100).toFixed(1)}%`;
    let streak = 0;
    for (let i = 0; i < settledTrends.length; i++) {
      if (settledTrends[i].status === "WIN") streak++; else break;
    }
    streakBox.innerText = `Streak: ${streak} 🔥`;
  }
}

async function openLiveAnalyticsCenter(matchId, homeTeam, awayTeam) {
  if(!matchId) return;
  document.getElementById("modal-teams-heading").innerText = `🎯 Live Match Center: ${homeTeam} vs ${awayTeam}`;
  document.getElementById("analytics-modal").classList.add("open");

  if(simulationInterval) clearInterval(simulationInterval);

  try {
    const res = await fetch(`${BASE_URL}/fixtures/statistics?fixture=${matchId}`, {
      method: 'GET', headers: { 'x-rapidapi-key': API_KEY, 'x-rapidapi-host': 'v3.football.api-sports.io' }
    });
    const data = await res.json();
    
    if(data.response && data.response.length > 0) {
      const homeStats = data.response[0].statistics;
      const awayStats = data.response[1].statistics;
      const getStatVal = (array, type) => { const item = array.find(s => s.type === type); return item && item.value ? item.value : '0'; };

      document.getElementById("stat-possession").innerText = `${getStatVal(homeStats, "Ball Possession")} - ${getStatVal(awayStats, "Ball Possession")}`;
      document.getElementById("stat-shots").innerText = `${getStatVal(homeStats, "Shots on Goal")} - ${getStatVal(awayStats, "Shots on Goal")}`;
      document.getElementById("stat-attacks").innerText = `${getStatVal(homeStats, "Attacks")} - ${getStatVal(awayStats, "Attacks")}`;
      document.getElementById("stat-corners").innerText = `${getStatVal(homeStats, "Corner Kicks")} - ${getStatVal(awayStats, "Corner Kicks")}`;
      document.getElementById("stat-fouls").innerText = `${getStatVal(homeStats, "Fouls")} - ${getStatVal(awayStats, "Fouls")}`;
      document.getElementById("live-action-ticker").innerText = "📊 Synchronized verified match event analysis matrices.";
      return;
    }
  } catch (err) { console.warn("Live analytical stream timeout."); }

  document.getElementById("live-action-ticker").innerText = `⚽ Watching field alignment positions for ${homeTeam}...`;
  simulationInterval = setInterval(() => {
    document.getElementById("stat-possession").innerText = `${Math.floor(Math.random()*15)+45}% - ${Math.floor(Math.random()*15)+40}%`;
    document.getElementById("stat-shots").innerText = `${Math.floor(Math.random()*5)+2} - ${Math.floor(Math.random()*4)+1}`;
  }, 4000);
}

function renderTrends() {
  const container = document.getElementById("trends-container");
  if (!container) return;
  if (settledTrends.length === 0) {
    container.innerHTML = `<div class="loading-state">No real predictions settled by the engine yet.</div>`;
    return;
  }
  container.innerHTML = "";
  settledTrends.forEach(trend => {
    const card = document.createElement("div");
    card.className = "match-card";
    const badgeClass = trend.status === "WIN" ? "success" : "failed";
    card.innerHTML = `
      <div class="match-info">${trend.league} • Concluded</div>
      <div class="teams-container">
        <div class="team"><img src="${trend.homeLogo}" class="team-badge" onerror="this.src='60208.png'"><div class="team-name">${trend.homeName}</div></div>
        <div class="vs-badge" style="background:rgba(0,255,102,0.1); color:#00ff66;">${trend.scoreline || "FT"}</div>
        <div class="team"><img src="${trend.awayLogo}" class="team-badge" onerror="this.src='60208.png'"><div class="team-name">${trend.awayName}</div></div>
      </div>
      <div class="trend-outcome">
        <div>Your Prediction: <strong style="color: #3b82f6;">${trend.userPick}</strong> | Outcome: <strong style="color: #94a3b8;">${trend.actualResult}</strong></div>
        <div class="status-badge ${badgeClass}">${trend.status}</div>
      </div>
    `;
    container.appendChild(card);
  });
}

function renderLeaderboard() {
  const tbody = document.querySelector("#leaderboard-table tbody");
  if (!tbody) return; tbody.innerHTML = "";
  const leaderboardData = [
    { rank: 1, name: "Bodunrinde_Joseph", accuracy: "91.4%", streak: "11 Wins" },
    { rank: 2, name: "AI_Visionary", accuracy: "84.2%", streak: "5 Wins" },
    { rank: 3, name: "DeWise_Director", accuracy: "79.8%", streak: "3 Wins" }
  ];
  leaderboardData.forEach(row => {
    const tr = document.createElement("tr");
    tr.innerHTML = `<td class="rank-text">#${row.rank}</td><td><strong>${row.name}</strong></td><td>${row.accuracy}</td><td><span class="streak-badge">${row.streak}</span></td>`;
    tbody.appendChild(tr);
  });
}

function toggleAuthMode() {
  isSignUpMode = !isSignUpMode;
  const title = document.getElementById("auth-title");
  const primaryBtn = document.getElementById("auth-primary-btn");
  const toggleLink = document.getElementById("auth-toggle-mode");
  if (isSignUpMode) {
    title.innerText = "Create Account"; primaryBtn.innerText = "Sign Up"; toggleLink.innerText = "Already have an account? Log In";
  } else {
    title.innerText = "Account Login"; primaryBtn.innerText = "Log In"; toggleLink.innerText = "Don't have an account? Sign Up";
  }
}

function processAuthAction() {
  const userIn = document.getElementById("auth-username").value.trim();
  const passIn = document.getElementById("auth-password").value.trim();
  if (!userIn || !passIn) return;
  let db = JSON.parse(localStorage.getItem('deWiseUsersDatabase')) || {};
  if (isSignUpMode) {
    db[userIn] = passIn; localStorage.setItem('deWiseUsersDatabase', JSON.stringify(db)); executeLoginState(userIn);
  } else {
    if (db[userIn] && db[userIn] === passIn) executeLoginState(userIn); else triggerActionNotification("Authentication Failure", "Invalid login parameters.", null, null, null);
  }
}

function executeLoginState(username) { loggedInUser = username; localStorage.setItem('deWiseActiveUser', username); applyUserHeaderGreeting(); switchActiveView("view-home"); }
function executeLogoutState() { loggedInUser = null; localStorage.removeItem('deWiseActiveUser'); applyUserHeaderGreeting(); switchActiveView("view-home"); }

// System Event Initialization
document.addEventListener("DOMContentLoaded", () => {
  applyUserHeaderGreeting();
  loadDataFeed();
  calculateDashboardMetrics();
  renderLeaderboard();
  updateNotificationBellUI();

  setInterval(() => { loadDataFeed(); }, 60000);

  document.querySelectorAll(".bottom-nav .nav-item").forEach(item => {
    item.addEventListener("click", (e) => { e.preventDefault(); switchActiveView(item.getAttribute("data-target")); });
  });

  document.getElementById("notif-center-trigger").addEventListener("click", (e) => {
    e.stopPropagation(); document.getElementById("notification-dropdown").classList.toggle("open");
  });

  document.getElementById("clear-notifs-action").addEventListener("click", (e) => {
    e.stopPropagation(); unreadNotificationsLog = []; localStorage.removeItem('deWiseUnreadNotifs'); updateNotificationBellUI();
  });

  document.addEventListener("click", () => { document.getElementById("notification-dropdown").classList.remove("open"); });
  document.getElementById("notification-dropdown").addEventListener("click", (e) => { e.stopPropagation(); });
  document.getElementById("logo-home-trigger").addEventListener("click", () => { switchActiveView("view-home"); });
  document.getElementById("theme-toggle-btn").addEventListener("click", () => { document.body.classList.toggle("light-theme"); document.body.classList.toggle("dark-theme"); });
  document.getElementById("close-modal-btn").addEventListener("click", () => { document.getElementById("analytics-modal").classList.remove("open"); if(simulationInterval) clearInterval(simulationInterval); });
  document.getElementById("profile-nav-btn").addEventListener("click", () => { switchActiveView("view-profile"); });
  document.getElementById("auth-toggle-mode").addEventListener("click", toggleAuthMode);
  document.getElementById("auth-primary-btn").addEventListener("click", processAuthAction);
  document.getElementById("auth-logout-btn").addEventListener("click", executeLogoutState);

  const filterButtons = document.querySelectorAll(".filter-btn");
  filterButtons.forEach(button => {
    button.addEventListener("click", (e) => {
      filterButtons.forEach(btn => btn.classList.remove("active"));
      e.currentTarget.classList.add("active");
      currentActiveFilter = e.currentTarget.getAttribute("data-league");
      filterAndRenderMatches();
    });
  });

  document.getElementById("close-slip").addEventListener("click", () => { document.getElementById("bet-slip").classList.remove("active"); });
});
