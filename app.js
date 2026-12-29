(() => {
  "use strict";

  const cfg = window.HJN_CONFIG || {};
  const configured = Boolean(
    cfg.supabaseUrl &&
    cfg.supabaseAnonKey &&
    !String(cfg.supabaseUrl).includes("YOUR_") &&
    !String(cfg.supabaseAnonKey).includes("YOUR_") &&
    window.supabase
  );
  const sb = configured ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey) : null;

  const CATEGORIES = ["All", "Haryana", "Politics", "Education", "Jobs", "Crime", "Sports", "India", "World"];
  const CAT_HI = {
    All: "सभी खबरें",
    Haryana: "हरियाणा",
    Politics: "राजनीति",
    Education: "शिक्षा",
    Jobs: "नौकरी",
    Crime: "अपराध",
    Sports: "खेल",
    India: "देश",
    World: "दुनिया"
  };

  const PAGE_SIZE = 9;
  const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
  const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];

  const state = {
    lang: localStorage.getItem("hjn_lang") || "hi",
    theme: localStorage.getItem("hjn_theme") || (window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light"),
    activeCategory: "All",
    visibleCount: PAGE_SIZE,
    stories: [],
    adminStories: [],
    editing: null,
    removeExistingImage: false,
    currentUser: null,
    isAdmin: false,
    activeArticle: null,
    articleFontSize: 16,
    confirmCallback: null,
    previewObjectUrl: null,
    authMode: "signin",
    savedIds: new Set(JSON.parse(localStorage.getItem("hjn_saved") || "[]")),
    hasBookmarksTable: true,
    hasLikesTable: true,
    hasCommentsTable: true,
    activeLikes: { count: 0, liked: false },
    activeComments: []
  };

  const $ = (id) => document.getElementById(id);
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function safeImgUrl(url) {
    if (!url) return "";
    const trimmed = String(url).trim();
    if (/^(https?:\/\/|blob:|data:image\/)/i.test(trimmed)) return trimmed;
    return "";
  }

  const catLabel = (cat) => (state.lang === "hi" ? CAT_HI[cat] || cat : cat);
  const sTitle = (s) => (state.lang === "hi" ? s.title_hi || s.title_en : s.title_en || s.title_hi) || "";
  const sSummary = (s) => (state.lang === "hi" ? s.summary_hi || s.summary_en : s.summary_en || s.summary_hi) || "";
  const sBody = (s) => (state.lang === "hi" ? s.body_hi || s.body_en : s.body_en || s.body_hi) || "";

  function readingMinutes(s) {
    const text = `${sSummary(s)} ${sBody(s)}`.trim();
    const words = text ? text.split(/\s+/).length : 0;
    const mins = Math.max(1, Math.round(words / 180));
    return state.lang === "hi" ? `${mins} मिनट पढ़ें` : `${mins} min read`;
  }

  function timeAgo(iso) {
    if (!iso) return "";
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return "";
    const diffSec = Math.floor((Date.now() - dt.getTime()) / 1000);
    if (diffSec < 60 && diffSec >= -60) return state.lang === "hi" ? "अभी-अभी" : "Just now";
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin > 0 && diffMin < 60) return state.lang === "hi" ? `${diffMin} मिनट पहले` : `${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr > 0 && diffHr < 24) return state.lang === "hi" ? `${diffHr} घंटे पहले` : `${diffHr}h ago`;
    const diffDay = Math.floor(diffHr / 24);
    if (diffDay === 1) return state.lang === "hi" ? "कल" : "Yesterday";
    if (diffDay > 1 && diffDay < 7) return state.lang === "hi" ? `${diffDay} दिन पहले` : `${diffDay}d ago`;
    return dt.toLocaleDateString(state.lang === "hi" ? "hi-IN" : "en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric"
    });
  }

  function fullDate(iso) {
    if (!iso) return "";
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return "";
    return dt.toLocaleDateString(state.lang === "hi" ? "hi-IN" : "en-IN", {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    });
  }

  function formatParagraphs(text) {
    const clean = String(text || "").trim();
    if (!clean) return "";
    return clean
      .split(/\n{2,}|\r\n\r\n/)
      .map((para) => `<p>${esc(para.trim()).replace(/\n/g, "<br>")}</p>`)
      .join("");
  }

  let toastTimer = null;
  function toast(msg, type = "") {
    const el = $("toast");
    el.textContent = msg;
    el.className = `toast show ${type}`.trim();
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2900);
  }

  function show(id) {
    $(id).classList.remove("hidden");
    document.body.style.overflow = "hidden";
  }

  function hide(id) {
    $(id).classList.add("hidden");
    const openModals = document.querySelectorAll(".modal:not(.hidden)");
    if (!openModals.length) document.body.style.overflow = "";
    if (id === "articleModal") {
      state.activeArticle = null;
      document.title = "Haryana Jan News | हरियाणा जन न्यूज़";
      const url = new URL(window.location.href);
      if (url.searchParams.has("story")) {
        url.searchParams.delete("story");
        history.replaceState({}, "", url.pathname + (url.search ? url.search : "") + url.hash);
      }
    }
  }

  function applyTheme() {
    document.documentElement.setAttribute("data-theme", state.theme);
    $("themeBtn").textContent = state.theme === "dark" ? "☀" : "☾";
    $("themeBtn").title = state.theme === "dark" ? "Switch to light mode" : "Switch to dark mode";
  }

  function updateStaticCopy() {
    document.documentElement.lang = state.lang;
    $("langBtn").textContent = state.lang === "hi" ? "EN" : "हिंदी";
    $("articleLangToggle").textContent = state.lang === "hi" ? "EN" : "हिंदी";
    document.querySelectorAll("[data-hi][data-en]").forEach((el) => {
      el.innerHTML = el.dataset[state.lang];
    });
    $("todayDate").textContent = new Date().toLocaleDateString(state.lang === "hi" ? "hi-IN" : "en-IN", {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric"
    });
    $("searchInput").placeholder = state.lang === "hi" ? "खोजें..." : "Search...";
    const ms = $("mobileSearchInput");
    if (ms) ms.placeholder = state.lang === "hi" ? "खबर खोजें / Search..." : "Search news...";
    updateAdminButtonUI();
  }

  function getUserDisplayName(user) {
    if (!user) return "";
    const meta = user.user_metadata || {};
    return String(meta.full_name || meta.name || meta.display_name || (user.email || "Reader").split("@")[0]).trim();
  }

  function updateAdminButtonUI() {
    const user = state.currentUser;
    if (user) {
      const name = getUserDisplayName(user);
      $("authOpenBtn").classList.add("hidden");
      $("userMenuWrap").classList.remove("hidden");
      $("userAvatar").textContent = (name[0] || "U").toUpperCase();
      $("userShortName").textContent = name.split(" ")[0];
      $("dropdownName").textContent = name;
      $("dropdownEmail").textContent = user.email || "";
      $("dropdownNewsroomBtn").classList.toggle("hidden", !state.isAdmin);
      $("footerAdmin").textContent = state.isAdmin ? "Newsroom Dashboard" : "Admin Login";
    } else {
      $("authOpenBtn").classList.remove("hidden");
      $("userMenuWrap").classList.add("hidden");
      $("userDropdown").classList.add("hidden");
      $("userMenuBtn").setAttribute("aria-expanded", "false");
      $("footerAdmin").textContent = "Admin Login";
    }
    $("savedCountBadge").textContent = state.savedIds.size;
  }

  function isMissingTableError(err) {
    if (!err) return false;
    const msg = `${err.code || ""} ${err.message || ""}`.toLowerCase();
    return msg.includes("42p01") || msg.includes("pgrst205") || msg.includes("does not exist") || msg.includes("not found");
  }

  function persistLocalBookmarks() {
    localStorage.setItem("hjn_saved", JSON.stringify([...state.savedIds]));
    $("savedCountBadge").textContent = state.savedIds.size;
  }

  async function loadBookmarks() {
    if (!sb || !state.currentUser || !state.hasBookmarksTable) {
      state.savedIds = new Set(JSON.parse(localStorage.getItem("hjn_saved") || "[]"));
      $("savedCountBadge").textContent = state.savedIds.size;
      return;
    }
    const { data, error } = await sb.from("bookmarks").select("news_id").eq("user_id", state.currentUser.id);
    if (error) {
      if (isMissingTableError(error)) state.hasBookmarksTable = false;
      state.savedIds = new Set(JSON.parse(localStorage.getItem("hjn_saved") || "[]"));
    } else {
      state.savedIds = new Set((data || []).map((r) => r.news_id));
      persistLocalBookmarks();
    }
    $("savedCountBadge").textContent = state.savedIds.size;
  }

  async function toggleBookmark(storyId) {
    if (!storyId || storyId === "preview") return;
    const currentlySaved = state.savedIds.has(storyId);
    if (currentlySaved) state.savedIds.delete(storyId);
    else state.savedIds.add(storyId);
    persistLocalBookmarks();

    if (sb && state.currentUser && state.hasBookmarksTable) {
      const res = currentlySaved
        ? await sb.from("bookmarks").delete().eq("user_id", state.currentUser.id).eq("news_id", storyId)
        : await sb.from("bookmarks").insert({ user_id: state.currentUser.id, news_id: storyId });
      if (res.error && isMissingTableError(res.error)) {
        state.hasBookmarksTable = false;
      }
    }

    toast(
      currentlySaved
        ? state.lang === "hi"
          ? "सेव सूची से हटाया गया"
          : "Removed from saved"
        : state.lang === "hi"
        ? "खबर सेव हो गई!"
        : "Article saved!",
      "success"
    );
    render();
    if (state.activeArticle?.story?.id === storyId) {
      updateArticleEngageUI();
    }
    if (!$("savedModal").classList.contains("hidden")) {
      renderSavedModal();
    }
  }

  function renderSavedModal() {
    const list = state.stories.filter((s) => state.savedIds.has(s.id));
    if (!list.length) {
      $("savedList").innerHTML = `<p class="muted" style="padding:18px 0;">${
        state.lang === "hi"
          ? "अभी कोई खबर सेव नहीं है। किसी भी खबर पर '🔖' दबाकर उसे यहाँ सेव करें।"
          : "No saved articles yet. Click Save on any article to keep it here."
      }</p>`;
      return;
    }
    $("savedList").innerHTML = list
      .map(
        (s) => `
      <div class="saved-row">
        <div class="saved-row-click" data-open-saved="${esc(s.id)}">
          <div class="saved-thumb">${safeImgUrl(s.image_url) ? `<img src="${esc(safeImgUrl(s.image_url))}" alt="">` : ""}</div>
          <div class="saved-meta">
            <strong>${esc(sTitle(s))}</strong>
            <small>${esc(catLabel(s.category))} • ${esc(timeAgo(s.published_at || s.created_at))}</small>
          </div>
        </div>
        <button type="button" class="outline-sm" data-unsave="${esc(s.id)}">${state.lang === "hi" ? "हटाएं" : "Remove"}</button>
      </div>`
      )
      .join("");
    $("savedList").querySelectorAll("[data-open-saved]").forEach((el) => {
      el.onclick = () => {
        hide("savedModal");
        openArticle(el.dataset.openSaved);
      };
    });
    $("savedList").querySelectorAll("[data-unsave]").forEach((el) => {
      el.onclick = () => toggleBookmark(el.dataset.unsave);
    });
  }

  function openAuthModal(mode = "signin") {
    state.authMode = mode;
    $("userDropdown").classList.add("hidden");
    $("authError").textContent = "";
    $("authSuccess").textContent = "";
    document.querySelectorAll(".auth-tab").forEach((t) => t.classList.toggle("active", t.dataset.authTab === mode));
    $("authNameLabel").classList.toggle("hidden", mode !== "signup");
    $("authTitle").textContent =
      mode === "signup"
        ? state.lang === "hi"
          ? "नया अकाउंट बनाएं"
          : "Create account"
        : state.lang === "hi"
        ? "लॉगिन करें"
        : "Sign in";
    $("authSubmitBtn").textContent =
      mode === "signup"
        ? state.lang === "hi"
          ? "अकाउंट बनाएं"
          : "Create account"
        : state.lang === "hi"
        ? "लॉगिन करें"
        : "Sign in";
    show("authModal");
  }

  function setCategory(cat, scrollToFeed = false) {
    state.activeCategory = cat;
    state.visibleCount = PAGE_SIZE;
    document.querySelectorAll("[data-cat-link]").forEach((a) => {
      a.classList.toggle("active", a.dataset.catLink === cat);
    });
    $("mainNav").classList.remove("mobile-show");
    $("mobileMenu").setAttribute("aria-expanded", "false");
    render();
    if (scrollToFeed) {
      $("latest").scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function renderTicker() {
    const track = $("breakingTrack");
    const breaking = state.stories.filter((s) => s.is_breaking);
    const items = breaking.length ? breaking : state.stories.slice(0, 3);

    if (!items.length) {
      track.classList.remove("scrolling");
      track.innerHTML = `<span class="ticker-item">${
        state.lang === "hi"
          ? "Haryana Jan News में आपका स्वागत है — हरियाणा, देश और दुनिया की ताज़ा खबरों के लिए जुड़े रहें।"
          : "Welcome to Haryana Jan News — stay tuned for the latest updates from Haryana, India and the world."
      }</span>`;
      return;
    }

    const markup = items
      .map(
        (s) =>
          `<span class="ticker-item"><span class="ticker-sep">●</span><button type="button" class="ticker-link" data-open-story="${esc(s.id)}">${esc(sTitle(s))}</button></span>`
      )
      .join("");

    if (items.length >= 2) {
      track.innerHTML = markup + markup;
      track.classList.add("scrolling");
    } else {
      track.innerHTML = markup;
      track.classList.remove("scrolling");
    }
    track.querySelectorAll("[data-open-story]").forEach((btn) => {
      btn.addEventListener("click", () => openArticle(btn.dataset.openStory));
    });
  }

  function mediaBlock(story, fallbackClass = "no-image") {
    const src = safeImgUrl(story.image_url);
    if (src) {
      return `<img src="${esc(src)}" alt="${esc(sTitle(story))}" loading="lazy">`;
    }
    return `<div class="${fallbackClass}" data-cat="${esc(story.category)}">${esc(catLabel(story.category))}</div>`;
  }

  function renderFeatured(q) {
    const section = $("featuredSection");
    const welcome = $("welcomeHero");

    if (!state.stories.length) {
      section.classList.add("hidden");
      welcome.classList.remove("hidden");
      return [];
    }

    welcome.classList.add("hidden");
    const showSpotlight = state.activeCategory === "All" && !q;
    if (!showSpotlight) {
      section.classList.add("hidden");
      return [];
    }

    const lead = state.stories.find((s) => s.is_breaking) || state.stories[0];
    const sideItems = state.stories.filter((s) => s.id !== lead.id).slice(0, 4);
    const hasSide = sideItems.length > 0;
    const leadImg = safeImgUrl(lead.image_url);

    section.classList.remove("hidden");
    section.innerHTML = `
      <div class="hero-grid ${hasSide ? "" : "solo"}">
        <article class="hero-card" data-open-story="${esc(lead.id)}">
          ${leadImg ? `<img class="hero-card-img" src="${esc(leadImg)}" alt="${esc(sTitle(lead))}">` : ""}
          <div class="hero-card-scrim"></div>
          <div class="hero-card-body">
            <div class="hero-tags">
              <span class="badge badge-cat">${esc(catLabel(lead.category))}</span>
              ${lead.is_breaking ? `<span class="badge badge-breaking">${state.lang === "hi" ? "ब्रेकिंग" : "BREAKING"}</span>` : ""}
              <span>${esc(timeAgo(lead.published_at || lead.created_at))}</span>
              <span>•</span>
              <span>${esc(readingMinutes(lead))}</span>
            </div>
            <h1>${esc(sTitle(lead))}</h1>
            <p>${esc(sSummary(lead))}</p>
            <span class="hero-cta">${state.lang === "hi" ? "पूरी खबर पढ़ें →" : "Read full story →"}</span>
          </div>
        </article>

        ${
          hasSide
            ? `<aside class="side-list">
                <h3 class="side-title">${state.lang === "hi" ? "ताज़ा सुर्खियाँ" : "Latest"}</h3>
                ${sideItems
                  .map(
                    (s) => `
                  <div class="headline-row" data-open-story="${esc(s.id)}">
                    <div class="headline-thumb">${mediaBlock(s)}</div>
                    <div class="headline-text">
                      <div class="headline-meta">
                        <span class="card-cat">${esc(catLabel(s.category))}</span>
                        <span>•</span>
                        <span>${esc(timeAgo(s.published_at || s.created_at))}</span>
                      </div>
                      <h4>${esc(sTitle(s))}</h4>
                    </div>
                  </div>`
                  )
                  .join("")}
              </aside>`
            : ""
        }
      </div>
    `;

    section.querySelectorAll("[data-open-story]").forEach((el) => {
      el.addEventListener("click", () => openArticle(el.dataset.openStory));
    });

    return [lead.id, ...sideItems.map((x) => x.id)];
  }

  function render() {
    renderTicker();

    const q = $("searchInput").value.trim().toLowerCase();
    $("clearSearchBtn").classList.toggle("hidden", !q);

    const featuredIds = renderFeatured(q);

    const filtered = state.stories.filter((s) => {
      const catOk = state.activeCategory === "All" || s.category === state.activeCategory;
      if (!catOk) return false;
      if (!q) return true;
      return [s.title_hi, s.title_en, s.summary_hi, s.summary_en, s.body_hi, s.body_en, s.category, CAT_HI[s.category]]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });

    let gridList = filtered;
    const hideFeedWhenAllInHero = state.activeCategory === "All" && !q && state.stories.length > 0 && state.stories.length <= featuredIds.length;
    if (state.activeCategory === "All" && !q && state.stories.length > featuredIds.length) {
      gridList = filtered.filter((s) => !featuredIds.includes(s.id));
    }

    const sectionHead = $("feedHead");
    const hasFilter = Boolean(q || state.activeCategory !== "All");
    $("resetFilterBtn").classList.toggle("hidden", !hasFilter);

    if (q) {
      $("sectionTitle").textContent = `"${$("searchInput").value.trim()}"`;
    } else if (state.activeCategory !== "All") {
      $("sectionTitle").textContent = catLabel(state.activeCategory);
    } else {
      $("sectionTitle").textContent = state.lang === "hi" ? "और खबरें" : "More Stories";
    }

    if (hideFeedWhenAllInHero) {
      sectionHead.classList.add("hidden");
      $("newsGrid").innerHTML = "";
      $("loadMoreWrap").classList.add("hidden");
      $("emptyState").classList.add("hidden");
      return;
    }

    sectionHead.classList.remove("hidden");

    const shown = gridList.slice(0, state.visibleCount);
    $("newsGrid").innerHTML = shown
      .map(
        (s) => `
      <article class="news-card" data-open-story="${esc(s.id)}">
        <div class="news-image">${mediaBlock(s)}</div>
        <div class="news-body">
          <div class="news-meta">
            <span class="card-cat">${esc(catLabel(s.category))}</span>
            <span>•</span>
            <span>${esc(timeAgo(s.published_at || s.created_at))}</span>
          </div>
          <h3>${esc(sTitle(s))}</h3>
          <p>${esc(sSummary(s))}</p>
          <div class="card-foot">
            <span class="read-link">${state.lang === "hi" ? "पढ़ें →" : "Read →"}</span>
            <div class="card-actions-right">
              <span>${esc(readingMinutes(s))}</span>
              <button type="button" class="bookmark-mini ${state.savedIds.has(s.id) ? "saved" : ""}" data-bookmark="${esc(s.id)}" title="${state.savedIds.has(s.id) ? "Saved" : "Save article"}" aria-label="Save article">${state.savedIds.has(s.id) ? "★" : "☆"}</button>
            </div>
          </div>
        </div>
      </article>`
      )
      .join("");

    $("newsGrid").querySelectorAll("[data-open-story]").forEach((el) => {
      el.addEventListener("click", (e) => {
        if (e.target.closest("[data-bookmark]")) return;
        openArticle(el.dataset.openStory);
      });
    });
    $("newsGrid").querySelectorAll("[data-bookmark]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleBookmark(btn.dataset.bookmark);
      });
    });

    $("status").textContent = gridList.length
      ? `${gridList.length} ${state.lang === "hi" ? (gridList.length === 1 ? "खबर" : "खबरें") : gridList.length === 1 ? "story" : "stories"}`
      : "";

    const hasMore = gridList.length > shown.length;
    $("loadMoreWrap").classList.toggle("hidden", !hasMore);

    const isEmpty = gridList.length === 0;
    $("emptyState").classList.toggle("hidden", !isEmpty);
    if (isEmpty) {
      if (q) {
        $("emptyTitle").textContent = state.lang === "hi" ? "कोई खबर नहीं मिली" : "No matching stories";
        $("emptySub").textContent = state.lang === "hi" ? "किसी अन्य शब्द से खोज कर देखें।" : "Try searching with a different keyword.";
        $("emptyResetBtn").classList.remove("hidden");
      } else if (state.activeCategory !== "All") {
        $("emptyTitle").textContent = state.lang === "hi" ? `${catLabel(state.activeCategory)} में अभी कोई खबर नहीं` : `No stories in ${state.activeCategory} yet`;
        $("emptySub").textContent = state.lang === "hi" ? "दूसरी श्रेणी देखें या बाद में फिर आएं।" : "Explore another category or check back soon.";
        $("emptyResetBtn").classList.remove("hidden");
      } else {
        $("emptyTitle").textContent = state.lang === "hi" ? "अभी कोई खबर प्रकाशित नहीं हुई" : "No stories published yet";
        $("emptySub").textContent = state.lang === "hi" ? "एडमिन लॉगिन करके पहली खबर प्रकाशित करें।" : "Sign in as admin to publish your first story.";
        $("emptyResetBtn").classList.add("hidden");
      }
    }
  }

  async function loadStories(showSpinner = false) {
    if (!sb) {
      $("loadingSkeleton").classList.add("hidden");
      $("errorBanner").classList.remove("hidden");
      $("errorBannerText").textContent = "Setup required: add your Supabase URL and publishable/anon key in config.js.";
      state.stories = [];
      render();
      return;
    }

    if (showSpinner) $("refreshBtn").classList.add("spinning");
    $("errorBanner").classList.add("hidden");

    try {
      const { data, error } = await sb
        .from("news")
        .select("*")
        .eq("status", "published")
        .order("published_at", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false });

      if (error) throw error;
      state.stories = data || [];
      $("loadingSkeleton").classList.add("hidden");
      render();

      // Open deep-linked story if URL contains ?story=<id>
      const urlStoryId = new URLSearchParams(window.location.search).get("story");
      if (urlStoryId && !state.activeArticle) {
        const found = state.stories.find((s) => s.id === urlStoryId);
        if (found) openArticle(found.id, false);
      }
    } catch (err) {
      console.error("loadStories failed:", err);
      $("loadingSkeleton").classList.add("hidden");
      $("errorBanner").classList.remove("hidden");
      $("errorBannerText").textContent =
        state.lang === "hi"
          ? "खबरें लोड करने में समस्या आई। कृपया इंटरनेट कनेक्शन जांचें और दोबारा प्रयास करें।"
          : "Could not load news right now. Please check your connection and try again.";
      render();
    } finally {
      $("refreshBtn").classList.remove("spinning");
    }
  }

  function updateArticleEngageUI() {
    const story = state.activeArticle?.story;
    if (!story) return;
    const saveBtn = $("articleSaveBtn");
    if (saveBtn) {
      const isSaved = state.savedIds.has(story.id);
      saveBtn.classList.toggle("active", isSaved);
      saveBtn.textContent = isSaved
        ? state.lang === "hi"
          ? "★ सेव है"
          : "★ Saved"
        : state.lang === "hi"
        ? "☆ सेव करें"
        : "☆ Save";
    }
    const likeBtn = $("articleLikeBtn");
    if (likeBtn) {
      likeBtn.classList.toggle("active", state.activeLikes.liked);
      likeBtn.textContent = `${state.activeLikes.liked ? "♥" : "♡"} ${
        state.lang === "hi" ? "लाइक" : "Like"
      }${state.activeLikes.count > 0 ? ` (${state.activeLikes.count})` : ""}`;
    }
  }

  function renderCommentsSection() {
    const box = $("commentsSection");
    if (!box || !state.activeArticle || state.activeArticle.isPreview) return;
    const comments = state.activeComments;
    const hi = state.lang === "hi";
    const canPost = Boolean(state.currentUser);

    box.innerHTML = `
      <h3>${hi ? "पाठकों की राय" : "Comments"} <span class="comment-count">${comments.length}</span></h3>
      ${
        !state.hasCommentsTable
          ? `<p class="muted">${
              state.isAdmin
                ? "Admin setup: run the new tables from supabase/schema.sql in Supabase SQL Editor to enable comments."
                : hi
                ? "कमेंट्स जल्द उपलब्ध होंगे।"
                : "Comments are not enabled yet."
            }</p>`
          : canPost
          ? `<form class="comment-form" id="commentForm">
               <textarea id="commentInput" maxlength="1000" required placeholder="${hi ? "अपनी राय लिखें..." : "Share your thoughts..."}"></textarea>
               <div class="comment-form-foot">
                 <small class="muted">${esc(getUserDisplayName(state.currentUser))}</small>
                 <button type="submit" class="primary" id="commentSubmitBtn">${hi ? "कमेंट पोस्ट करें" : "Post comment"}</button>
               </div>
             </form>`
          : `<div class="comment-signin-box">
               <span>${hi ? "कमेंट लिखने के लिए साइन इन करें — पढ़ना बिल्कुल मुफ़्त है।" : "Sign in to join the discussion — reading is always free."}</span>
               <button type="button" class="outline-sm" id="commentSignInBtn">${hi ? "लॉगिन करें" : "Sign in"}</button>
             </div>`
      }
      <div class="comment-list">
        ${
          comments.length
            ? comments
                .map((c) => {
                  const canDel = state.isAdmin || (state.currentUser && state.currentUser.id === c.user_id);
                  return `
                    <div class="comment-item">
                      <div class="comment-head">
                        <div><strong>${esc(c.author_name)}</strong> <small>• ${esc(timeAgo(c.created_at))}</small></div>
                        ${canDel ? `<button type="button" class="comment-del" data-del-comment="${esc(c.id)}">${hi ? "हटाएं" : "Delete"}</button>` : ""}
                      </div>
                      <p class="comment-body">${esc(c.body)}</p>
                    </div>`;
                })
                .join("")
            : state.hasCommentsTable
            ? `<p class="muted">${hi ? "अभी कोई कमेंट नहीं — पहले बनें!" : "No comments yet — be the first to share your view!"}</p>`
            : ""
        }
      </div>
    `;

    const signInBtn = $("commentSignInBtn");
    if (signInBtn) signInBtn.onclick = () => openAuthModal("signin");

    const form = $("commentForm");
    if (form) {
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const text = $("commentInput").value.trim();
        if (!text || !state.currentUser || !state.activeArticle) return;
        const btn = $("commentSubmitBtn");
        btn.disabled = true;
        const { error } = await sb.from("comments").insert({
          news_id: state.activeArticle.story.id,
          user_id: state.currentUser.id,
          author_name: getUserDisplayName(state.currentUser).slice(0, 80),
          body: text
        });
        btn.disabled = false;
        if (error) {
          if (isMissingTableError(error)) {
            state.hasCommentsTable = false;
            renderCommentsSection();
          } else {
            toast(error.message, "error");
          }
          return;
        }
        $("commentInput").value = "";
        toast(hi ? "कमेंट पोस्ट हो गया!" : "Comment posted!", "success");
        await loadArticleSocial(state.activeArticle.story.id);
      });
    }

    box.querySelectorAll("[data-del-comment]").forEach((btn) => {
      btn.onclick = async () => {
        const { error } = await sb.from("comments").delete().eq("id", btn.dataset.delComment);
        if (error) toast(error.message, "error");
        else {
          toast(hi ? "कमेंट हटाया गया" : "Comment deleted", "success");
          await loadArticleSocial(state.activeArticle.story.id);
        }
      };
    });
  }

  async function loadArticleSocial(storyId) {
    state.activeLikes = { count: 0, liked: false };
    state.activeComments = [];
    if (!sb || !storyId || storyId === "preview") return;

    const likesPromise = sb.from("article_likes").select("user_id").eq("news_id", storyId);
    const commentsPromise = sb
      .from("comments")
      .select("id,news_id,user_id,author_name,body,created_at")
      .eq("news_id", storyId)
      .order("created_at", { ascending: false });

    const [likesRes, commentsRes] = await Promise.all([likesPromise, commentsPromise]);

    if (likesRes.error) {
      if (isMissingTableError(likesRes.error)) state.hasLikesTable = false;
    } else {
      state.hasLikesTable = true;
      const rows = likesRes.data || [];
      state.activeLikes = {
        count: rows.length,
        liked: Boolean(state.currentUser && rows.some((r) => r.user_id === state.currentUser.id))
      };
    }

    if (commentsRes.error) {
      if (isMissingTableError(commentsRes.error)) state.hasCommentsTable = false;
    } else {
      state.hasCommentsTable = true;
      state.activeComments = commentsRes.data || [];
    }

    if (state.activeArticle?.story?.id === storyId) {
      updateArticleEngageUI();
      renderCommentsSection();
    }
  }

  async function toggleLike(storyId) {
    if (!state.currentUser) {
      openAuthModal("signin");
      toast(state.lang === "hi" ? "लाइक करने के लिए लॉगिन करें" : "Sign in to like this story");
      return;
    }
    if (!state.hasLikesTable) {
      toast(
        state.isAdmin
          ? "Admin setup: run updated supabase/schema.sql in Supabase SQL Editor to enable likes."
          : state.lang === "hi"
          ? "लाइक फीचर अभी सक्रिय नहीं है"
          : "Likes are not enabled yet"
      );
      return;
    }
    const liked = state.activeLikes.liked;
    const res = liked
      ? await sb.from("article_likes").delete().eq("user_id", state.currentUser.id).eq("news_id", storyId)
      : await sb.from("article_likes").insert({ user_id: state.currentUser.id, news_id: storyId });
    if (res.error) {
      if (isMissingTableError(res.error)) state.hasLikesTable = false;
      else toast(res.error.message, "error");
      return;
    }
    state.activeLikes = {
      liked: !liked,
      count: Math.max(0, state.activeLikes.count + (liked ? -1 : 1))
    };
    updateArticleEngageUI();
  }

  function renderArticleView(story, isPreview = false) {
    state.activeArticle = { story, isPreview };
    state.activeLikes = { count: 0, liked: false };
    state.activeComments = [];
    const titleText = sTitle(story);
    const summaryText = sSummary(story);
    const bodyText = sBody(story);
    const shareUrl = isPreview ? window.location.href : `${window.location.origin}${window.location.pathname}?story=${encodeURIComponent(story.id)}`;
    const shareText = `${titleText} — Haryana Jan News`;

    if (!isPreview) {
      document.title = `${titleText} | Haryana Jan News`;
    }

    const related = !isPreview
      ? [
          ...state.stories.filter((x) => x.id !== story.id && x.category === story.category),
          ...state.stories.filter((x) => x.id !== story.id && x.category !== story.category)
        ].slice(0, 3)
      : [];

    const imgSrc = safeImgUrl(story.image_url);
    $("articleContent").style.setProperty("--article-font", `${state.articleFontSize}px`);
    $("articleContent").innerHTML = `
      <div class="article-badges">
        <span class="badge badge-cat">${esc(catLabel(story.category))}</span>
        ${story.is_breaking ? `<span class="badge badge-breaking">${state.lang === "hi" ? "ब्रेकिंग" : "BREAKING"}</span>` : ""}
        ${isPreview ? `<span class="badge badge-featured">PREVIEW</span>` : ""}
      </div>
      <h1>${esc(titleText)}</h1>
      <div class="article-meta-line">
        <span>${esc(fullDate(story.published_at || story.created_at || new Date().toISOString()))}</span>
        <span>•</span>
        <span>${esc(readingMinutes(story))}</span>
      </div>
      ${summaryText ? `<p class="article-summary">${esc(summaryText)}</p>` : ""}
      ${imgSrc ? `<img class="article-hero-img" src="${esc(imgSrc)}" alt="${esc(titleText)}">` : ""}
      <div class="article-body">${formatParagraphs(bodyText)}</div>

      ${
        !isPreview
          ? `<div class="article-engage">
               <button type="button" class="engage-btn" id="articleLikeBtn">♡ ${state.lang === "hi" ? "लाइक" : "Like"}</button>
               <button type="button" class="engage-btn" id="articleSaveBtn">☆ ${state.lang === "hi" ? "सेव करें" : "Save"}</button>
             </div>
             <div class="share-bar">
               <span class="share-label">${state.lang === "hi" ? "शेयर करें:" : "Share:"}</span>
               <a class="share-btn wa" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(`${shareText}\n${shareUrl}`)}">WhatsApp</a>
               <a class="share-btn x" target="_blank" rel="noopener" href="https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(shareUrl)}">X / Twitter</a>
               <a class="share-btn fb" target="_blank" rel="noopener" href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}">Facebook</a>
               <button type="button" class="share-btn" id="copyStoryLinkBtn">${state.lang === "hi" ? "लिंक कॉपी करें" : "Copy link"}</button>
             </div>
             <div id="commentsSection" class="comments-box"></div>`
          : ""
      }

      ${
        related.length
          ? `<div class="related-box">
              <h3>${state.lang === "hi" ? "यह भी पढ़ें" : "Related Stories"}</h3>
              <div class="related-grid">
                ${related
                  .map(
                    (r) => `
                  <div class="related-card" data-open-related="${esc(r.id)}">
                    ${safeImgUrl(r.image_url) ? `<img src="${esc(safeImgUrl(r.image_url))}" alt="" loading="lazy">` : ""}
                    <div>${esc(sTitle(r))}</div>
                  </div>`
                  )
                  .join("")}
              </div>
            </div>`
          : ""
      }
    `;

    const likeBtn = $("articleLikeBtn");
    if (likeBtn) likeBtn.onclick = () => toggleLike(story.id);
    const saveBtn = $("articleSaveBtn");
    if (saveBtn) saveBtn.onclick = () => toggleBookmark(story.id);

    const copyBtn = $("copyStoryLinkBtn");
    if (copyBtn) {
      copyBtn.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(shareUrl);
          toast(state.lang === "hi" ? "लिंक कॉपी हो गया!" : "Link copied!", "success");
        } catch {
          toast(shareUrl);
        }
      });
    }

    $("articleContent").querySelectorAll("[data-open-related]").forEach((el) => {
      el.addEventListener("click", () => {
        openArticle(el.dataset.openRelated);
        $("articleModal").querySelector(".article-card").scrollTop = 0;
      });
    });

    $("readingProgress").style.width = "0%";
    if (!isPreview) {
      updateArticleEngageUI();
      renderCommentsSection();
      loadArticleSocial(story.id);
    }
  }

  function openArticle(id, updateUrl = true) {
    const story = state.stories.find((x) => x.id === id) || state.adminStories.find((x) => x.id === id);
    if (!story) return;
    if (updateUrl) {
      const url = new URL(window.location.href);
      url.searchParams.set("story", story.id);
      history.replaceState({}, "", url.pathname + url.search);
    }
    renderArticleView(story, false);
    show("articleModal");
    $("articleModal").querySelector(".article-card").scrollTop = 0;
  }

  function openInfo(key) {
    const hi = state.lang === "hi";
    const pages = {
      about: {
        eyebrow: "HARYANA JAN NEWS",
        title: hi ? "हमारे बारे में" : "About Haryana Jan News",
        html: hi
          ? `<p><strong>Haryana Jan News (हरियाणा जन न्यूज़)</strong> एक स्वतंत्र डिजिटल न्यूज़ पोर्टल है, जिसका उद्देश्य हरियाणा के हर ज़िले, गांव और शहर की ज़रूरी खबरें तेज़, साफ़ और ज़िम्मेदारी के साथ आप तक पहुँचाना है।</p>
             <p>हम राजनीति, शिक्षा, सरकारी नौकरी, अपराध, खेल, देश और दुनिया से जुड़ी प्रमुख खबरों को हिंदी और अंग्रेज़ी — दोनों भाषाओं में प्रकाशित करते हैं।</p>`
          : `<p><strong>Haryana Jan News</strong> is an independent digital news portal focused on delivering clear, timely, and responsible journalism from across Haryana, India, and the world.</p>
             <p>We publish stories in both Hindi and English covering state news, politics, education, jobs, crime, sports, national, and global developments.</p>`
      },
      contact: {
        eyebrow: hi ? "संपर्क सूत्र" : "NEWSROOM DESK",
        title: hi ? "खबर या सुझाव भेजें" : "Send a News Tip",
        html: `
          <p class="muted">${
            hi
              ? "अपने इलाके की खबर, जनसमस्या या सुझाव सीधे हमारे न्यूज़रूम तक पहुँचाएं।"
              : "Share local news, civic issues, or feedback directly with our newsroom."
          }</p>
          <form id="tipForm">
            <div class="tip-form-grid">
              <label>${hi ? "आपका नाम *" : "Your name *"}
                <input id="tipName" required maxlength="80" placeholder="${hi ? "जैसे: अमित शर्मा" : "e.g. Amit Sharma"}">
              </label>
              <label>${hi ? "ज़िला / शहर" : "District / City"}
                <input id="tipLocation" maxlength="100" placeholder="${hi ? "जैसे: रोहतक, हिसार" : "e.g. Rohtak, Hisar"}">
              </label>
            </div>
            <label>${hi ? "फ़ोन या ईमेल (वैकल्पिक)" : "Phone or Email (optional)"}
              <input id="tipContact" maxlength="120" placeholder="${hi ? "संपर्क के लिए" : "So our editor can follow up"}">
            </label>
            <label>${hi ? "खबर / संदेश *" : "Story / Message *"}
              <textarea id="tipMessage" rows="4" required minlength="5" maxlength="2000" placeholder="${hi ? "पूरी जानकारी और तारीख लिखें..." : "Share details, date and facts..."}"></textarea>
            </label>
            <button type="submit" id="tipSubmitBtn" class="primary full">${hi ? "न्यूज़रूम को भेजें" : "Send to Newsroom"}</button>
            <p id="tipError" class="error"></p>
            <p id="tipSuccess" class="success-msg"></p>
          </form>`
      },
      editorial: {
        eyebrow: hi ? "पत्रकारिता मानक" : "STANDARDS",
        title: hi ? "संपादकीय नीति" : "Editorial Policy",
        html: hi
          ? `<ul>
               <li><strong>तथ्य-जांच:</strong> किसी भी खबर को प्रकाशित करने से पहले विश्वसनीय स्रोतों से पुष्टि करने का प्रयास किया जाता है।</li>
               <li><strong>निष्पक्षता:</strong> हम किसी राजनीतिक दल या समूह के पक्ष में नहीं बल्कि जनता के हित में रिपोर्टिंग करते हैं।</li>
               <li><strong>त्वरित सुधार:</strong> यदि किसी रिपोर्ट में तथ्यात्मक त्रुटि पाई जाती है, तो उसे तुरंत अपडेट और सुधार किया जाता है।</li>
             </ul>`
          : `<ul>
               <li><strong>Fact-checking:</strong> Stories are checked against reliable sources before publication.</li>
               <li><strong>Impartiality:</strong> We report in the public interest, independent of political or commercial pressure.</li>
               <li><strong>Corrections:</strong> Verified factual errors are promptly corrected and updated.</li>
             </ul>`
      },
      privacy: {
        eyebrow: hi ? "गोपनीयता" : "LEGAL",
        title: hi ? "गोपनीयता नीति" : "Privacy Policy",
        html: hi
          ? `<p>Haryana Jan News पर सार्वजनिक खबरें पढ़ने के लिए किसी अकाउंट या व्यक्तिगत जानकारी की आवश्यकता नहीं होती।</p>
             <p>आपकी भाषा (हिंदी/EN) और थीम (लाइट/डार्क) की पसंद केवल आपके ब्राउज़र में स्थानीय रूप से सेव रहती है।</p>`
          : `<p>You do not need an account or personal details to read public news on Haryana Jan News.</p>
             <p>Your language (Hindi/EN) and theme (Light/Dark) preferences are stored only in your browser's local storage.</p>`
      }
    };

    const page = pages[key] || pages.about;
    $("infoContent").innerHTML = `<div class="info-body"><p class="eyebrow">${esc(page.eyebrow)}</p><h2>${esc(page.title)}</h2>${page.html}</div>`;
    const tipForm = $("tipForm");
    if (tipForm) {
      tipForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        if (!sb) return;
        const btn = $("tipSubmitBtn");
        btn.disabled = true;
        $("tipError").textContent = "";
        $("tipSuccess").textContent = "";
        try {
          const payload = {
            name: $("tipName").value.trim(),
            location: $("tipLocation").value.trim() || null,
            contact: $("tipContact").value.trim() || null,
            message: $("tipMessage").value.trim()
          };
          const { error } = await sb.from("news_tips").insert(payload);
          if (error) {
            $("tipError").textContent = isMissingTableError(error)
              ? state.lang === "hi"
                ? "सुझाव बॉक्स अभी तैयार नहीं है। कृपया बाद में प्रयास करें।"
                : "Tip submission is not enabled yet. Please try again later."
              : error.message;
            return;
          }
          tipForm.reset();
          $("tipSuccess").textContent =
            state.lang === "hi"
              ? "धन्यवाद! आपकी जानकारी हमारे न्यूज़रूम तक पहुँच गई है।"
              : "Thank you! Your tip has been sent to our newsroom.";
          toast(state.lang === "hi" ? "खबर भेज दी गई!" : "News tip submitted!", "success");
        } finally {
          btn.disabled = false;
        }
      });
    }
    show("infoModal");
  }

  function askConfirm(title, text, onOk) {
    $("confirmTitle").textContent = title;
    $("confirmText").textContent = text;
    state.confirmCallback = onOk;
    show("confirmModal");
  }

  /* ============ Admin Auth & CMS ============ */
  async function checkAdminStatus(user) {
    state.currentUser = user || null;
    if (!sb || !user) {
      state.isAdmin = false;
      updateAdminButtonUI();
      return false;
    }
    const { data, error } = await sb.from("admin_users").select("user_id").eq("user_id", user.id).maybeSingle();
    state.isAdmin = !error && Boolean(data);
    updateAdminButtonUI();
    return state.isAdmin;
  }

  async function openAdminPortal() {
    if (!sb) {
      toast("Supabase is not configured in config.js", "error");
      return;
    }
    const { data } = await sb.auth.getSession();
    const user = data?.session?.user || null;
    if (user && (await checkAdminStatus(user))) {
      $("adminEmailLabel").textContent = user.email || "";
      show("editorModal");
      await refreshAdmin();
    } else {
      $("loginError").textContent = "";
      show("loginModal");
    }
  }

  function updateCounters() {
    $("titleHiCount").textContent = `${$("titleHi").value.length}/180`;
    $("titleEnCount").textContent = `${$("titleEn").value.length}/180`;
    $("summaryHiCount").textContent = `${$("summaryHi").value.length}/350`;
    $("summaryEnCount").textContent = `${$("summaryEn").value.length}/350`;
    $("bodyHiCount").textContent = `${$("bodyHi").value.length} chars`;
    $("bodyEnCount").textContent = `${$("bodyEn").value.length} chars`;
  }

  function updateSaveButtonLabel() {
    const isPub = $("isPublished").checked;
    const isEdit = Boolean($("storyId").value);
    if (isEdit) {
      $("saveStoryBtn").textContent = isPub ? "Update & Publish" : "Update as Draft";
    } else {
      $("saveStoryBtn").textContent = isPub ? "Save & Publish" : "Save as Draft";
    }
  }

  function clearPreviewObjectUrl() {
    if (state.previewObjectUrl) {
      URL.revokeObjectURL(state.previewObjectUrl);
      state.previewObjectUrl = null;
    }
  }

  function setImagePreview(src) {
    if (src) {
      $("imagePreview").src = src;
      $("imagePreviewWrap").classList.remove("hidden");
      $("dropzoneHint").classList.add("hidden");
    } else {
      $("imagePreview").removeAttribute("src");
      $("imagePreviewWrap").classList.add("hidden");
      $("dropzoneHint").classList.remove("hidden");
    }
  }

  function resetForm() {
    clearPreviewObjectUrl();
    $("storyForm").reset();
    $("storyId").value = "";
    $("isPublished").checked = true;
    $("isBreaking").checked = false;
    state.editing = null;
    state.removeExistingImage = false;
    $("editingBanner").classList.add("hidden");
    $("writeTabBtn").textContent = "Write a story";
    $("saveMessage").textContent = "";
    setImagePreview("");
    updateCounters();
    updateSaveButtonLabel();
  }

  function switchTab(tab) {
    document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
    $("manageTab").classList.toggle("hidden", tab !== "manage");
    $("writeTab").classList.toggle("hidden", tab !== "write");
    $("tipsTab").classList.toggle("hidden", tab !== "tips");
    $("teamTab").classList.toggle("hidden", tab !== "team");
    if (tab === "team") refreshTeam();
  }

  async function refreshTeam() {
    if (!sb) return;
    $("teamMsg").textContent = "";
    const { data, error } = await sb.rpc("hjn_list_admins");
    if (error) {
      $("addAdminForm").classList.add("hidden");
      $("adminTeamList").innerHTML = `<p class="muted" style="padding:12px 0;">One-time setup: run the <code>hjn_list_admins</code> block from <code>supabase/schema.sql</code> in Supabase SQL Editor to manage admins by email here.</p>`;
      return;
    }
    const rows = data || [];
    const ownerRow = rows.find((a) => a.is_owner) || rows[0];
    const amOwner = Boolean(ownerRow && state.currentUser && state.currentUser.id === ownerRow.user_id);
    $("addAdminForm").classList.toggle("hidden", !amOwner);
    if (!amOwner) {
      $("teamOk").textContent = "";
      $("teamMsg").textContent = "";
    }

    $("adminTeamList").innerHTML =
      (!amOwner ? `<p class="muted" style="margin:0 0 10px;">Only the Owner (Super Admin) can add or remove admins.</p>` : "") +
      rows
        .map((a) => {
          const isOwner = Boolean(a.is_owner || (ownerRow && a.user_id === ownerRow.user_id));
          const isSelf = state.currentUser && state.currentUser.id === a.user_id;
          return `
            <div class="team-row">
              <div>
                <strong>${esc(a.email || a.user_id)} ${isOwner ? `<span class="pill pill-break">Owner</span>` : ""} ${isSelf ? `<span class="pill pill-pub">You</span>` : ""}</strong>
                <small>Added ${esc(timeAgo(a.created_at))}</small>
              </div>
              ${amOwner && !isOwner && !isSelf ? `<button type="button" class="outline-sm delete" data-remove-admin="${esc(a.user_id)}" data-admin-email="${esc(a.email || "")}">Remove</button>` : ""}
            </div>`;
        })
        .join("");
    $("adminTeamList").querySelectorAll("[data-remove-admin]").forEach((btn) => {
      btn.onclick = () => {
        askConfirm(
          "Remove admin access?",
          `${btn.dataset.adminEmail || "This user"} will no longer be able to edit or publish news.`,
          async () => {
            const { error: remErr } = await sb.rpc("hjn_remove_admin", { target_user_id: btn.dataset.removeAdmin });
            if (remErr) toast(remErr.message, "error");
            else {
              toast("Admin removed", "success");
              await refreshTeam();
            }
          }
        );
      };
    });
  }

  async function refreshTips() {
    if (!sb) return;
    const { data, error } = await sb.from("news_tips").select("*").order("created_at", { ascending: false });
    if (error) {
      $("tipsBadge").classList.add("hidden");
      $("adminTipsList").innerHTML = isMissingTableError(error)
        ? `<p class="muted" style="padding:18px 0;">Admin setup: run the <code>news_tips</code> block from <code>supabase/schema.sql</code> in Supabase SQL Editor to receive reader tips here.</p>`
        : `<p class="error">${esc(error.message)}</p>`;
      return;
    }
    const tips = data || [];
    $("tipsBadge").textContent = tips.length;
    $("tipsBadge").classList.toggle("hidden", tips.length === 0);
    if (!tips.length) {
      $("adminTipsList").innerHTML = `<p class="muted" style="text-align:center;padding:24px 0;">No reader tips yet.</p>`;
      return;
    }
    $("adminTipsList").innerHTML = tips
      .map(
        (t) => `
      <div class="tip-card">
        <div class="tip-head">
          <strong>${esc(t.name)}</strong>
          <button type="button" class="outline-sm delete" data-del-tip="${esc(t.id)}">Delete</button>
        </div>
        <div class="tip-meta">
          ${t.location ? `${esc(t.location)} • ` : ""}${t.contact ? `${esc(t.contact)} • ` : ""}${esc(timeAgo(t.created_at))}
        </div>
        <p class="tip-body">${esc(t.message)}</p>
      </div>`
      )
      .join("");
    $("adminTipsList").querySelectorAll("[data-del-tip]").forEach((btn) => {
      btn.onclick = async () => {
        const { error: delErr } = await sb.from("news_tips").delete().eq("id", btn.dataset.delTip);
        if (delErr) toast(delErr.message, "error");
        else {
          toast("Tip removed", "success");
          await refreshTips();
        }
      };
    });
  }

  function renderAdminStats() {
    const all = state.adminStories;
    $("statTotal").textContent = all.length;
    $("statPublished").textContent = all.filter((s) => s.status === "published").length;
    $("statDraft").textContent = all.filter((s) => s.status === "draft").length;
    $("statBreaking").textContent = all.filter((s) => s.is_breaking).length;
  }

  function renderAdminList() {
    const q = $("adminSearch").value.trim().toLowerCase();
    const statusFilter = $("adminStatusFilter").value;
    const catFilter = $("adminCatFilter").value;

    const list = state.adminStories.filter((s) => {
      if (statusFilter === "published" && s.status !== "published") return false;
      if (statusFilter === "draft" && s.status !== "draft") return false;
      if (statusFilter === "breaking" && !s.is_breaking) return false;
      if (catFilter !== "All" && s.category !== catFilter) return false;
      if (!q) return true;
      return [s.title_hi, s.title_en, s.summary_hi, s.category].join(" ").toLowerCase().includes(q);
    });

    if (!list.length) {
      $("adminStories").innerHTML = `<p class="muted" style="text-align:center;padding:24px 0;">${
        state.adminStories.length ? "No stories match the current filters." : "No stories yet. Click \"+ Write story\" to publish your first article!"
      }</p>`;
      return;
    }

    $("adminStories").innerHTML = list
      .map(
        (s) => `
      <div class="admin-row">
        <div class="admin-row-main">
          <div class="admin-thumb">
            ${safeImgUrl(s.image_url) ? `<img src="${esc(safeImgUrl(s.image_url))}" alt="">` : esc(s.category.slice(0, 3).toUpperCase())}
          </div>
          <div class="admin-row-text">
            <strong>${esc(s.title_hi || s.title_en)}</strong>
            <div class="admin-row-meta">
              <span class="pill ${s.status === "published" ? "pill-pub" : "pill-draft"}">${esc(s.status)}</span>
              ${s.is_breaking ? `<span class="pill pill-break">Breaking</span>` : ""}
              <span>${esc(s.category)}</span>
              <span>•</span>
              <span>${esc(timeAgo(s.published_at || s.created_at))}</span>
            </div>
          </div>
        </div>
        <div class="row-actions">
          <button type="button" data-view="${esc(s.id)}">View</button>
          <button type="button" data-edit="${esc(s.id)}">Edit</button>
          <button type="button" data-toggle-break="${esc(s.id)}" class="${s.is_breaking ? "active-flag" : ""}">${s.is_breaking ? "★ Breaking" : "☆ Breaking"}</button>
          <button type="button" data-toggle-pub="${esc(s.id)}">${s.status === "published" ? "Unpublish" : "Publish"}</button>
          <button type="button" class="delete" data-delete="${esc(s.id)}">Delete</button>
        </div>
      </div>`
      )
      .join("");

    $("adminStories").querySelectorAll("[data-view]").forEach((b) => {
      b.onclick = () => openArticle(b.dataset.view, false);
    });
    $("adminStories").querySelectorAll("[data-edit]").forEach((b) => {
      b.onclick = () => {
        const s = state.adminStories.find((x) => x.id === b.dataset.edit);
        if (s) editStory(s);
      };
    });
    $("adminStories").querySelectorAll("[data-toggle-break]").forEach((b) => {
      b.onclick = () => {
        const s = state.adminStories.find((x) => x.id === b.dataset.toggleBreak);
        if (s) toggleBreaking(s);
      };
    });
    $("adminStories").querySelectorAll("[data-toggle-pub]").forEach((b) => {
      b.onclick = () => {
        const s = state.adminStories.find((x) => x.id === b.dataset.togglePub);
        if (s) togglePublish(s);
      };
    });
    $("adminStories").querySelectorAll("[data-delete]").forEach((b) => {
      b.onclick = () => {
        const s = state.adminStories.find((x) => x.id === b.dataset.delete);
        if (s) confirmDeleteStory(s);
      };
    });
  }

  async function refreshAdmin() {
    const { data, error } = await sb.from("news").select("*").order("created_at", { ascending: false });
    if (error) {
      toast(`Unable to load newsroom: ${error.message}`, "error");
      return;
    }
    state.adminStories = data || [];
    renderAdminStats();
    renderAdminList();
    refreshTips();
  }

  function editStory(s) {
    resetForm();
    state.editing = s;
    $("storyId").value = s.id;
    $("titleHi").value = s.title_hi || "";
    $("titleEn").value = s.title_en || "";
    $("summaryHi").value = s.summary_hi || "";
    $("summaryEn").value = s.summary_en || "";
    $("bodyHi").value = s.body_hi || "";
    $("bodyEn").value = s.body_en || "";
    $("category").value = s.category || "Haryana";
    $("imageUrlInput").value = s.image_url || "";
    $("isBreaking").checked = Boolean(s.is_breaking);
    $("isPublished").checked = s.status === "published";
    if (safeImgUrl(s.image_url)) setImagePreview(safeImgUrl(s.image_url));
    $("editingBanner").classList.remove("hidden");
    $("writeTabBtn").textContent = "Edit story";
    updateCounters();
    updateSaveButtonLabel();
    switchTab("write");
  }

  async function togglePublish(s) {
    const status = s.status === "published" ? "draft" : "published";
    const { error } = await sb
      .from("news")
      .update({
        status,
        published_at: status === "published" ? s.published_at || new Date().toISOString() : null,
        updated_at: new Date().toISOString()
      })
      .eq("id", s.id);
    if (error) toast(error.message, "error");
    else {
      toast(status === "published" ? "Story published!" : "Moved to drafts", "success");
      await Promise.all([refreshAdmin(), loadStories()]);
    }
  }

  async function toggleBreaking(s) {
    const nextVal = !s.is_breaking;
    const { error } = await sb
      .from("news")
      .update({ is_breaking: nextVal, updated_at: new Date().toISOString() })
      .eq("id", s.id);
    if (error) toast(error.message, "error");
    else {
      toast(nextVal ? "Added to Breaking News ticker" : "Removed from Breaking ticker", "success");
      await Promise.all([refreshAdmin(), loadStories()]);
    }
  }

  function extractStoragePath(url) {
    if (!url || !cfg.supabaseUrl) return null;
    const marker = "/storage/v1/object/public/news-images/";
    const idx = String(url).indexOf(marker);
    if (idx === -1) return null;
    return decodeURIComponent(url.slice(idx + marker.length).split("?")[0]);
  }

  function confirmDeleteStory(s) {
    askConfirm(
      "Delete this story permanently?",
      `"${s.title_hi || s.title_en}" will be removed from Haryana Jan News.`,
      async () => {
        const { error } = await sb.from("news").delete().eq("id", s.id);
        if (error) {
          toast(error.message, "error");
          return;
        }
        const path = extractStoragePath(s.image_url);
        if (path) {
          sb.storage.from("news-images").remove([path]).catch(() => {});
        }
        toast("Story deleted", "success");
        await Promise.all([refreshAdmin(), loadStories()]);
      }
    );
  }

  function handleSelectedFile(file) {
    if (!file) return;
    if (!ALLOWED_TYPES.includes(file.type)) {
      $("saveMessage").textContent = "Please choose a JPG, PNG, or WebP image.";
      $("imageFile").value = "";
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      $("saveMessage").textContent = "Image must be under 5 MB.";
      $("imageFile").value = "";
      return;
    }
    $("saveMessage").textContent = "";
    state.removeExistingImage = false;
    clearPreviewObjectUrl();
    state.previewObjectUrl = URL.createObjectURL(file);
    setImagePreview(state.previewObjectUrl);
  }

  async function compressImage(file) {
    try {
      const bitmap = await createImageBitmap(file);
      const maxW = 1400;
      const scale = bitmap.width > maxW ? maxW / bitmap.width : 1;
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      const ctx = canvas.getContext("2d");
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", 0.82));
      if (!blob || blob.size >= file.size) return file;
      return new File([blob], `${crypto.randomUUID()}.webp`, { type: "image/webp" });
    } catch {
      return file;
    }
  }

  /* ============ Event Wiring ============ */
  function bindEvents() {
    $("langBtn").onclick = () => {
      state.lang = state.lang === "hi" ? "en" : "hi";
      localStorage.setItem("hjn_lang", state.lang);
      updateStaticCopy();
      render();
    };

    $("articleLangToggle").onclick = () => {
      state.lang = state.lang === "hi" ? "en" : "hi";
      localStorage.setItem("hjn_lang", state.lang);
      updateStaticCopy();
      render();
      if (state.activeArticle) renderArticleView(state.activeArticle.story, state.activeArticle.isPreview);
    };

    $("themeBtn").onclick = () => {
      state.theme = state.theme === "dark" ? "light" : "dark";
      localStorage.setItem("hjn_theme", state.theme);
      applyTheme();
    };

    $("brandHome").onclick = (e) => {
      e.preventDefault();
      $("searchInput").value = "";
      setCategory("All");
      window.scrollTo({ top: 0, behavior: "smooth" });
    };

    $("mobileMenu").onclick = () => {
      const open = $("mainNav").classList.toggle("mobile-show");
      $("mobileMenu").setAttribute("aria-expanded", String(open));
    };

    $("mobileSearchBtn").onclick = () => {
      const open = $("mainNav").classList.add("mobile-show");
      $("mobileMenu").setAttribute("aria-expanded", "true");
      setTimeout(() => $("mobileSearchInput").focus(), 40);
      return open;
    };

    $("mobileSearchInput").oninput = () => {
      $("searchInput").value = $("mobileSearchInput").value;
      state.visibleCount = PAGE_SIZE;
      render();
    };

    $("refreshBtn").onclick = () => loadStories(true);
    $("retryBtn").onclick = () => loadStories(true);

    document.querySelectorAll("[data-cat-link]").forEach((a) => {
      a.onclick = (e) => {
        e.preventDefault();
        $("searchInput").value = "";
        setCategory(a.dataset.catLink, a.dataset.catLink !== "All");
        if (a.dataset.catLink === "All") window.scrollTo({ top: 0, behavior: "smooth" });
      };
    });

    $("searchInput").oninput = () => {
      const ms = $("mobileSearchInput");
      if (ms && ms.value !== $("searchInput").value) ms.value = $("searchInput").value;
      state.visibleCount = PAGE_SIZE;
      render();
    };
    $("clearSearchBtn").onclick = () => {
      $("searchInput").value = "";
      const ms = $("mobileSearchInput");
      if (ms) ms.value = "";
      render();
      $("searchInput").focus();
    };
    const resetAllFilters = () => {
      $("searchInput").value = "";
      const ms = $("mobileSearchInput");
      if (ms) ms.value = "";
      setCategory("All");
    };
    $("resetFilterBtn").onclick = resetAllFilters;
    $("emptyResetBtn").onclick = resetAllFilters;
    $("loadMoreBtn").onclick = () => {
      state.visibleCount += PAGE_SIZE;
      render();
    };

    document.querySelectorAll("[data-info]").forEach((btn) => {
      btn.onclick = () => openInfo(btn.dataset.info);
    });

    $("footerAdmin").onclick = $("heroAdminBtn").onclick = openAdminPortal;
    $("authOpenBtn").onclick = () => openAuthModal("signin");
    $("dropdownNewsroomBtn").onclick = () => {
      $("userDropdown").classList.add("hidden");
      openAdminPortal();
    };
    $("openSavedBtn").onclick = () => {
      $("userDropdown").classList.add("hidden");
      renderSavedModal();
      show("savedModal");
    };
    $("userMenuBtn").onclick = (e) => {
      e.stopPropagation();
      const hidden = $("userDropdown").classList.toggle("hidden");
      $("userMenuBtn").setAttribute("aria-expanded", String(!hidden));
    };
    document.addEventListener("click", (e) => {
      if (!e.target.closest("#userMenuWrap")) {
        $("userDropdown").classList.add("hidden");
        $("userMenuBtn").setAttribute("aria-expanded", "false");
      }
    });
    $("userSignOutBtn").onclick = async () => {
      if (sb) await sb.auth.signOut();
      state.currentUser = null;
      state.isAdmin = false;
      await loadBookmarks();
      updateAdminButtonUI();
      if (state.activeArticle && !state.activeArticle.isPreview) {
        await loadArticleSocial(state.activeArticle.story.id);
      }
      toast(state.lang === "hi" ? "लॉग आउट हो गया" : "Signed out");
    };

    document.querySelectorAll(".auth-tab").forEach((t) => {
      t.onclick = () => openAuthModal(t.dataset.authTab);
    });

    $("authForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!sb) return;
      const btn = $("authSubmitBtn");
      btn.disabled = true;
      $("authError").textContent = "";
      $("authSuccess").textContent = "";

      const email = $("authEmail").value.trim();
      const password = $("authPassword").value;
      const name = $("authName").value.trim();

      try {
        if (state.authMode === "signup") {
          const { data, error } = await sb.auth.signUp({
            email,
            password,
            options: { data: { full_name: name || email.split("@")[0] } }
          });
          if (error) {
            $("authError").textContent = error.message;
            return;
          }
          if (data?.session?.user) {
            await checkAdminStatus(data.session.user);
            await loadBookmarks();
            hide("authModal");
            toast(state.lang === "hi" ? "अकाउंट बन गया! स्वागत है।" : "Account created! Welcome.", "success");
          } else {
            $("authSuccess").textContent =
              state.lang === "hi"
                ? "अकाउंट बन गया! कृपया अपना ईमेल इनबॉक्स वेरीफाई करें।"
                : "Account created! Please verify your email inbox to sign in.";
          }
        } else {
          const { data, error } = await sb.auth.signInWithPassword({ email, password });
          if (error) {
            $("authError").textContent = error.message;
            return;
          }
          await checkAdminStatus(data.user);
          await loadBookmarks();
          $("authPassword").value = "";
          hide("authModal");
          if (state.activeArticle && !state.activeArticle.isPreview) {
            await loadArticleSocial(state.activeArticle.story.id);
          }
          toast(
            state.isAdmin
              ? "Welcome back, Editor!"
              : state.lang === "hi"
              ? "लॉगिन सफल!"
              : "Signed in!",
            "success"
          );
        }
      } finally {
        btn.disabled = false;
      }
    });

    const sendPasswordReset = async (emailInputId, errId, okId) => {
      if (!sb) return;
      $(errId).textContent = "";
      $(okId).textContent = "";
      const email = $(emailInputId).value.trim();
      if (!email) {
        $(errId).textContent = state.lang === "hi" ? "कृपया पहले अपना ईमेल लिखें।" : "Please enter your email address first.";
        $(emailInputId).focus();
        return;
      }
      const { error } = await sb.auth.resetPasswordForEmail(email, {
        redirectTo: window.location.origin + window.location.pathname
      });
      if (error) {
        $(errId).textContent = error.message;
      } else {
        $(okId).textContent =
          state.lang === "hi"
            ? "पासवर्ड रीसेट लिंक आपके ईमेल पर भेज दिया गया है!"
            : "Password reset link sent! Check your email inbox.";
      }
    };

    $("forgotPassBtn").onclick = () => sendPasswordReset("authEmail", "authError", "authSuccess");
    $("adminForgotBtn").onclick = () => sendPasswordReset("loginEmail", "loginError", "loginSuccess");

    $("resetForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!sb) return;
      const btn = $("resetSubmitBtn");
      btn.disabled = true;
      $("resetError").textContent = "";
      try {
        const { error } = await sb.auth.updateUser({ password: $("newPasswordInput").value });
        if (error) {
          $("resetError").textContent = error.message;
          return;
        }
        $("newPasswordInput").value = "";
        hide("resetModal");
        toast(state.lang === "hi" ? "पासवर्ड अपडेट हो गया!" : "Password updated!", "success");
      } finally {
        btn.disabled = false;
      }
    });

    document.querySelectorAll("[data-close]").forEach((b) => {
      b.onclick = () => hide(b.dataset.close);
    });

    ["resetModal", "authModal", "savedModal", "loginModal", "editorModal", "articleModal", "infoModal", "confirmModal"].forEach((id) => {
      $(id).addEventListener("click", (e) => {
        if (e.target.id === id) hide(id);
      });
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        ["confirmModal", "infoModal", "savedModal", "resetModal", "authModal", "articleModal", "editorModal", "loginModal"].forEach((id) => {
          if (!$(id).classList.contains("hidden")) hide(id);
        });
      }
    });

    // Font controls & reading progress
    $("fontSmaller").onclick = () => {
      state.articleFontSize = Math.max(13, state.articleFontSize - 2);
      $("articleContent").style.setProperty("--article-font", `${state.articleFontSize}px`);
    };
    $("fontReset").onclick = () => {
      state.articleFontSize = 16;
      $("articleContent").style.setProperty("--article-font", "16px");
    };
    $("fontLarger").onclick = () => {
      state.articleFontSize = Math.min(24, state.articleFontSize + 2);
      $("articleContent").style.setProperty("--article-font", `${state.articleFontSize}px`);
    };

    const articleCard = $("articleModal").querySelector(".article-card");
    articleCard.addEventListener("scroll", () => {
      const max = articleCard.scrollHeight - articleCard.clientHeight;
      const pct = max > 0 ? Math.min(100, (articleCard.scrollTop / max) * 100) : 0;
      $("readingProgress").style.width = `${pct}%`;
    });

    // Scroll to top
    window.addEventListener("scroll", () => {
      $("scrollTopBtn").classList.toggle("hidden", window.scrollY < 450);
    });
    $("scrollTopBtn").onclick = () => window.scrollTo({ top: 0, behavior: "smooth" });

    // Confirm modal
    $("confirmCancel").onclick = () => {
      state.confirmCallback = null;
      hide("confirmModal");
    };
    $("confirmOk").onclick = async () => {
      const cb = state.confirmCallback;
      state.confirmCallback = null;
      hide("confirmModal");
      if (cb) await cb();
    };

    // Admin login
    $("loginForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!sb) return;
      const btn = $("loginSubmitBtn");
      btn.disabled = true;
      btn.textContent = "Signing in...";
      $("loginError").textContent = "";

      try {
        const { data, error } = await sb.auth.signInWithPassword({
          email: $("loginEmail").value.trim(),
          password: $("loginPassword").value
        });
        if (error) {
          $("loginError").textContent = error.message;
          return;
        }
        const ok = await checkAdminStatus(data.user);
        if (!ok) {
          await sb.auth.signOut();
          $("loginError").textContent = "This account is not authorised as an editor in admin_users.";
          return;
        }
        $("adminEmailLabel").textContent = data.user.email || "";
        $("loginPassword").value = "";
        hide("loginModal");
        show("editorModal");
        await refreshAdmin();
        toast("Welcome to the Newsroom!", "success");
      } finally {
        btn.disabled = false;
        btn.textContent = "Sign in";
      }
    });

    $("logoutBtn").onclick = async () => {
      await sb.auth.signOut();
      state.currentUser = null;
      state.isAdmin = false;
      updateAdminButtonUI();
      hide("editorModal");
      toast("Logged out");
    };

    document.querySelectorAll(".tab").forEach((b) => {
      b.onclick = () => switchTab(b.dataset.tab);
    });

    $("newStoryQuickBtn").onclick = () => {
      resetForm();
      switchTab("write");
    };
    $("addAdminForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!sb) return;
      const email = $("newAdminEmail").value.trim();
      if (!email) return;
      const btn = $("addAdminBtn");
      btn.disabled = true;
      $("teamMsg").textContent = "";
      $("teamOk").textContent = "";
      try {
        const { error } = await sb.rpc("hjn_add_admin_by_email", { target_email: email });
        if (error) {
          $("teamMsg").textContent = error.message;
          return;
        }
        $("newAdminEmail").value = "";
        $("teamOk").textContent = `${email} is now an admin!`;
        toast("Admin added!", "success");
        await refreshTeam();
      } finally {
        btn.disabled = false;
      }
    });
    $("discardEditBtn").onclick = () => resetForm();
    $("cancelEdit").onclick = () => {
      resetForm();
      switchTab("manage");
    };

    ["adminSearch", "adminStatusFilter", "adminCatFilter"].forEach((id) => {
      $(id).addEventListener(id === "adminSearch" ? "input" : "change", renderAdminList);
    });

    ["titleHi", "titleEn", "summaryHi", "summaryEn", "bodyHi", "bodyEn"].forEach((id) => {
      $(id).addEventListener("input", updateCounters);
    });
    $("isPublished").addEventListener("change", updateSaveButtonLabel);

    // Image dropzone & URL input
    $("imageFile").addEventListener("change", (e) => handleSelectedFile(e.target.files[0]));
    $("imageDropzone").addEventListener("dragover", (e) => {
      e.preventDefault();
      $("imageDropzone").classList.add("dragover");
    });
    $("imageDropzone").addEventListener("dragleave", () => $("imageDropzone").classList.remove("dragover"));
    $("imageDropzone").addEventListener("drop", (e) => {
      e.preventDefault();
      $("imageDropzone").classList.remove("dragover");
      const file = e.dataTransfer?.files?.[0];
      if (file) {
        const dt = new DataTransfer();
        dt.items.add(file);
        $("imageFile").files = dt.files;
        handleSelectedFile(file);
      }
    });
    $("imageUrlInput").addEventListener("input", () => {
      if ($("imageFile").files[0]) return;
      const url = safeImgUrl($("imageUrlInput").value);
      state.removeExistingImage = false;
      setImagePreview(url);
    });
    $("removeImageBtn").addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      $("imageFile").value = "";
      $("imageUrlInput").value = "";
      clearPreviewObjectUrl();
      state.removeExistingImage = true;
      setImagePreview("");
    });

    // Preview before publishing
    $("previewDraftBtn").onclick = () => {
      const urlVal = state.previewObjectUrl || safeImgUrl($("imageUrlInput").value) || (!state.removeExistingImage ? state.editing?.image_url : "");
      const draft = {
        id: "preview",
        title_hi: $("titleHi").value.trim() || "शीर्षक (Preview)",
        title_en: $("titleEn").value.trim(),
        summary_hi: $("summaryHi").value.trim(),
        summary_en: $("summaryEn").value.trim(),
        body_hi: $("bodyHi").value.trim(),
        body_en: $("bodyEn").value.trim(),
        category: $("category").value,
        image_url: urlVal || null,
        is_breaking: $("isBreaking").checked,
        created_at: new Date().toISOString()
      };
      renderArticleView(draft, true);
      show("articleModal");
    };

    // Save story
    $("storyForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!sb) return;
      const saveBtn = $("saveStoryBtn");
      saveBtn.disabled = true;
      saveBtn.textContent = "Saving...";
      $("saveMessage").textContent = "";

      try {
        const id = $("storyId").value;
        const previousImg = state.editing?.image_url || null;
        let imageUrl = state.removeExistingImage ? null : $("imageUrlInput").value.trim() || previousImg;
        const file = $("imageFile").files[0];

        if (file) {
          if (!ALLOWED_TYPES.includes(file.type)) {
            $("saveMessage").textContent = "Only JPG, PNG or WebP images are allowed.";
            return;
          }
          if (file.size > MAX_IMAGE_BYTES) {
            $("saveMessage").textContent = "Image must be under 5 MB.";
            return;
          }
          const originalKB = Math.round(file.size / 1024);
          const uploadFile = await compressImage(file);
          const compressedKB = Math.round(uploadFile.size / 1024);
          const ext = uploadFile.type === "image/webp" ? "webp" : uploadFile.type === "image/png" ? "png" : "jpg";
          const path = `${crypto.randomUUID()}.${ext}`;
          const up = await sb.storage.from("news-images").upload(path, uploadFile, { contentType: uploadFile.type, upsert: false });
          if (up.error) {
            $("saveMessage").textContent = `Image upload failed: ${up.error.message}`;
            return;
          }
          if (uploadFile.size < file.size) {
            toast(`Image compressed: ${originalKB} KB → ${compressedKB} KB`);
          }
          imageUrl = sb.storage.from("news-images").getPublicUrl(path).data.publicUrl;
        } else if (imageUrl && !safeImgUrl(imageUrl)) {
          $("saveMessage").textContent = "Image URL must start with https:// or http://";
          return;
        }

        const status = $("isPublished").checked ? "published" : "draft";
        const nowIso = new Date().toISOString();
        const publishedAt =
          status === "published" ? state.editing?.published_at || nowIso : null;

        const payload = {
          title_hi: $("titleHi").value.trim(),
          title_en: $("titleEn").value.trim() || null,
          summary_hi: $("summaryHi").value.trim(),
          summary_en: $("summaryEn").value.trim() || null,
          body_hi: $("bodyHi").value.trim(),
          body_en: $("bodyEn").value.trim() || null,
          category: $("category").value,
          image_url: imageUrl || null,
          is_breaking: $("isBreaking").checked,
          status,
          published_at: publishedAt,
          updated_at: nowIso
        };

        const res = id ? await sb.from("news").update(payload).eq("id", id) : await sb.from("news").insert(payload);
        if (res.error) {
          $("saveMessage").textContent = res.error.message;
          return;
        }

        // Clean up old replaced image from storage (best-effort)
        if (previousImg && previousImg !== imageUrl) {
          const oldPath = extractStoragePath(previousImg);
          if (oldPath) sb.storage.from("news-images").remove([oldPath]).catch(() => {});
        }

        toast(id ? "Story updated!" : status === "published" ? "Story published!" : "Draft saved!", "success");
        resetForm();
        switchTab("manage");
        await Promise.all([refreshAdmin(), loadStories()]);
      } finally {
        saveBtn.disabled = false;
        updateSaveButtonLabel();
      }
    });

    if (sb) {
      sb.auth.onAuthStateChange(async (event, session) => {
        if (event === "PASSWORD_RECOVERY") {
          $("resetError").textContent = "";
          show("resetModal");
          return;
        }
        if (event === "SIGNED_IN" && session?.user && state.currentUser?.id !== session.user.id) {
          await checkAdminStatus(session.user);
          await loadBookmarks();
        } else if (!session?.user) {
          state.currentUser = null;
          state.isAdmin = false;
          updateAdminButtonUI();
        }
      });
    }
  }

  /* ============ Init ============ */
  async function init() {
    $("year").textContent = new Date().getFullYear();
    applyTheme();
    updateStaticCopy();
    updateCounters();
    updateSaveButtonLabel();
    bindEvents();

    if (sb) {
      const { data } = await sb.auth.getSession();
      if (data?.session?.user) {
        await checkAdminStatus(data.session.user);
      }
    }
    await loadBookmarks();
    await loadStories();

    if (new URLSearchParams(window.location.search).get("admin") === "1") {
      openAdminPortal();
    }
  }

  init();
})();
