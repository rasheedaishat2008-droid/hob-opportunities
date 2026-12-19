/* HOB Opportunities frontend for the current multi-tab Apps Script API. */
(function () {
  'use strict';
  const cfg = window.HOB_SITE_CONFIG || {};
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const state = { opportunities: [], services: [], stories: [], blueMinutes: [], errors: {} };

  const API_FIELDS = {
    id: ['ID'],
    title: ['Title', 'Story Title', 'Service Name', 'Name'],
    slug: ['URL Slug'],
    org: ['Organization', 'Organisation', 'Provider'],
    cat: ['Category'],
    caption: ['Webpage Caption', 'Short Caption', 'Summary', 'Description', 'Excerpt'],
    eligibility: ['Eligibility and Eligible Countries'],
    funding: ['Funding and Benefits'],
    qualifications: ['Required Qualifications'],
    documents: ['Required Documents'],
    steps: ['Step-by-Step Application Instructions'],
    apply: ['Direct Application Link'],
    deadline: ['Deadline and Time Zone'],
    guide: ['Full Opportunity Guide'],
    official: ['Official Opportunity URL'],
    added: ['Date Added'],
    image: ['Image URL', 'Image', 'Thumbnail URL', 'Cover Image']
  };

  const LOCAL_FACTS = [
    { Title: 'The ocean is Earth’s largest living space', Content: 'The ocean covers about 70% of Earth’s surface.', Source: 'NOAA Ocean Exploration', 'Source URL': 'https://oceanexplorer.noaa.gov/ocean-fact/explored/' },
    { Title: 'Most of Earth’s water is in the ocean', Content: 'The ocean holds about 97% of Earth’s water.', Source: 'NOAA Ocean Service', 'Source URL': 'https://oceanservice.noaa.gov/facts/wherewater.html' },
    { Title: 'Tiny ocean life has a major role', Content: 'Scientists estimate roughly half of Earth’s oxygen production comes from the ocean, much of it from plankton.', Source: 'NOAA Ocean Service', 'Source URL': 'https://oceanservice.noaa.gov/facts/ocean-oxygen.html' },
    { Title: 'There is still much to map', Content: 'More than 23% of the seafloor has been mapped in high resolution; much remains to be explored.', Source: 'NOAA Ocean Exploration', 'Source URL': 'https://oceanexplorer.noaa.gov/explainers/mapping/' }
  ];

  const escapeHtml = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]);

  function field(record, names) {
    for (const name of (Array.isArray(names) ? names : [names])) {
      if (record && record[name] != null && String(record[name]).trim()) return String(record[name]).trim();
    }
    return '';
  }

  function safeUrl(raw) {
    let s = String(raw || '').trim();
    if (!s) return '';
    if (s.startsWith('//')) {
      s = 'https:' + s;
    } else if (!/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[/#.?]/.test(s)) {
      // no scheme: treat emails as mailto, everything else as an https website
      s = (/^[^\s/@]+@[^\s/@]+\.[^\s/@]+$/.test(s) ? 'mailto:' : 'https://') + s;
    }
    try {
      const u = new URL(s, location.origin);
      return ['http:', 'https:', 'mailto:'].includes(u.protocol) ? u.href : '';
    } catch (_) {
      return '';
    }
  }

  function endpoint(type) {
    const base = String(cfg.API_URL || '').trim();
    if (!/^https:\/\//i.test(base) || base.includes('PASTE_YOUR_')) {
      throw new Error('Set the deployed Apps Script /exec URL in assets/config.js.');
    }
    const url = new URL(base);
    if (type && type !== 'opportunities') url.searchParams.set('type', type);
    return url.href;
  }

  // ---- Feed cache: repeat visits load instantly and keep working if Apps Script is down ----
  const CACHE_MS = 10 * 60 * 1000;   // reuse a saved copy for 10 minutes
  function cacheGet(type) {
    try {
      const c = JSON.parse(localStorage.getItem('hobFeed:' + type) || 'null');
      return c && Array.isArray(c.data) ? c : null;
    } catch (_) { return null; }
  }
  function cacheSet(type, data) {
    try { localStorage.setItem('hobFeed:' + type, JSON.stringify({ t: Date.now(), data })); } catch (_) {}
  }
  async function fetchFeed(type) {
    const cached = cacheGet(type);
    if (cached && Date.now() - cached.t < CACHE_MS) return cached.data;
    try {
      const data = await fetchFeedLive(type);
      cacheSet(type, data);
      return data;
    } catch (e) {
      if (cached) return cached.data;   // show the last good copy instead of an error
      throw e;
    }
  }

  async function fetchFeedLive(type) {
    const url = endpoint(type);
    const response = await fetch(url, { cache: 'no-store', headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (!Array.isArray(data)) throw new Error('The Apps Script endpoint did not return a JSON array.');

    if (type !== 'opportunities') {
      const isOpportunity = (r) => Boolean(
        /scholar|grant|fellow|intern|training|undergraduate|\bjob\b/i.test(field(r, ['Category'])) ||
        field(r, ['Funding and Benefits']) ||
        field(r, ['Eligibility and Eligible Countries']) ||
        field(r, ['Direct Application Link'])
      );
      if (data.some(isOpportunity)) {
        throw new Error(`The ${type} endpoint returned opportunity listings. Check the Apps Script deployment and the matching sheet tab.`);
      }
      if (type === 'blueminutes') {
        return data.filter((r) => isFeedRowPublished(r) &&
          field(r, ['Title','Headline','Name','Fact Title','News Title']) &&
          field(r, ['Content','Fact','Body','Summary','Description','News','Text','Blue Minute']));
      }
      if (type === 'stories') {
        return data.filter((r) =>
          field(r, ['Title','Story Title','Headline','Name','Beneficiary Name','Person Name']) &&
          field(r, ['Story','Success Story','Testimonial','Story Text','Content','Description','Outcome','Message','Summary','Excerpt']));
      }
      if (type === 'services') {
        return data.filter((r) =>
          field(r, ['Title','Service Name','Name','Service']) &&
          (field(r, ['Description','Summary','Details','Service Description','Content']) || field(r, ['URL','Link','Service URL','Website'])));
      }
      throw new Error(`Unsupported feed type: ${type}`);
    }
    return data;
  }

  function isFeedRowPublished(record) {
    const status = field(record, ['Status','Publication Status','Review Status','Publication Status and Public Webpage Link']);
    return !status || /^(active|published|live|approved|public|visible|yes|true)(\b|\s|[-|])/i.test(status);
  }

  function categoryLabel(raw) {
    const t = String(raw || '').toLowerCase();
    if (t.includes('undergraduate')) return 'Undergraduate opportunities';
    if (t.includes('scholar')) return 'Scholarships';
    if (t.includes('grant') || t.includes('funding') || t.includes('research')) return 'Grants';
    if (t.includes('fellow')) return 'Fellowships';
    if (t.includes('intern')) return 'Internships';
    if (t.includes('blue economy') || (t.includes('blue') && t.includes('job')) || t.includes('career')) return 'Blue jobs';
    if (t.includes('job')) return 'Jobs';
    if (t.includes('training') || t.includes('sponsor')) return 'Trainings & sponsorships';
    return raw || 'Opportunity';
  }

  function recordId(r) {
    return field(r, API_FIELDS.id) || `${field(r, API_FIELDS.title)}|${field(r, API_FIELDS.org)}`;
  }

  function slug(r) {
    const supplied = field(r, API_FIELDS.slug);
    if (supplied) return supplied.toLowerCase();
    return field(r, API_FIELDS.title)
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  function detailUrl(r) {
    const s = slug(r);
    return s ? `/opportunity/${encodeURIComponent(s)}/` : `/opportunity/?id=${encodeURIComponent(recordId(r))}`;
  }

  // ---- Ocean images: stable per record + real Image URL support ----
  const SCENE_COUNT = 10;
  const SCENE_WINDOW = 6;
  let recentScenes = [];

  function resetScenes() {
    recentScenes = [];
  }

  function imageIndex(record) {
    const key = recordId(record) || field(record, API_FIELDS.title) || 'hob';
    let hash = 0;
    for (let i = 0; i < key.length; i++) {
      hash = (hash * 33 + key.charCodeAt(i)) | 0;
    }
    const preferred = Math.abs(hash) % SCENE_COUNT;
    const nearby = recentScenes.slice(-SCENE_WINDOW);
    const used = new Set(recentScenes);

    for (let step = 0; step < SCENE_COUNT; step++) {
      const candidate = (preferred + step) % SCENE_COUNT;
      if (!used.has(candidate) && !nearby.includes(candidate)) {
        recentScenes.push(candidate);
        return candidate;
      }
    }

    for (let step = 0; step < SCENE_COUNT; step++) {
      const candidate = (preferred + step) % SCENE_COUNT;
      if (!nearby.includes(candidate)) {
        recentScenes.push(candidate);
        return candidate;
      }
    }

    recentScenes.push(preferred);
    return preferred;
  }

  function scene(record, extra, altText) {
    const title = field(record, API_FIELDS.title) || 'Opportunity';
    const alt = altText || `${title} — opportunity image`;
    const imageUrl = safeUrl(field(record, API_FIELDS.image));
    const extraClass = extra ? ` ${extra}` : '';

    if (imageUrl) {
      return `<img class="op-photo${extraClass}" src="${escapeHtml(imageUrl)}" alt="${escapeHtml(alt)}" loading="lazy" decoding="async">`;
    }

    const n = imageIndex(record);
    return `<div class="ocean-photo scene-${n}${extraClass}" role="img" aria-label="${escapeHtml(alt)}"></div>`;
  }
  // ---- end image block ----

  function savedIds() {
    try {
      return JSON.parse(localStorage.getItem('hobSavedOpportunities') || '[]');
    } catch (_) {
      return [];
    }
  }

  function toggleSaved(id) {
    const current = savedIds();
    const next = current.includes(id) ? current.filter((x) => x !== id) : current.concat(id);
    localStorage.setItem('hobSavedOpportunities', JSON.stringify(next));
    renderOpportunityViews();
  }

  function bindSaves(root = document) {
    $$('[data-save]', root).forEach((b) => b.addEventListener('click', () => toggleSaved(b.dataset.save)));
  }

  function cleanListingText(text) {
    const s = String(text || '').replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').trim();
    if (!s) return '';
    const low = s.toLowerCase();
    const signals = ['close menu home', 'search asia africa', 'deadlines approaching', 'join our mailing list', 'privacy policy disclaimer contact', 'od live series young person'];
    if (signals.some((x) => low.includes(x))) return '';
    const words = low.match(/[a-z]{3,}/g) || [];
    const navWords = ['home','scholarships','fellowships','jobs','internships','search','contact','grants','blog','specials'];
    if (words.length > 36 && navWords.filter((w) => words.filter((x) => x === w).length >= 3).length >= 3) return '';
    return s;
  }

  function generatedGuide(text) {
    const t = String(text || '').toLowerCase();
    return /(?:^|\n)\s*(overview|eligibility|funding(?: and benefits)?|qualifications|documents|application steps|how to apply)\s*:/m.test(t) ||
      (t.includes('overview:') && t.includes('eligibility:') && t.includes('funding and benefits:'));
  }

  function guideIsRepeated(guide, sections) {
    const normalize = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const g = normalize(guide);
    if (!g) return true;
    const sourceParts = sections.map(normalize).filter((s) => s.length > 28);
    return sourceParts.some((s) => g === s || g.includes(s));
  }

  // ---- Deadlines: closing-soon / closed labels and newest-first sorting ----
  const MONTHS = { jan:0, january:0, feb:1, february:1, mar:2, march:2, apr:3, april:3, may:4, jun:5, june:5, jul:6, july:6, aug:7, august:7, sep:8, sept:8, september:8, oct:9, october:9, nov:10, november:10, dec:11, december:11 };

  function deadlineDate(text) {
    const s = String(text || '');
    const found = [];
    let m;
    const iso = /\b(20\d{2})-(\d{2})-(\d{2})\b/g;
    while ((m = iso.exec(s))) found.push(new Date(+m[1], +m[2] - 1, +m[3]));
    const dmy = /\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([A-Za-z]{3,9})\.?,?\s+(20\d{2})\b/g;
    while ((m = dmy.exec(s))) { const mo = MONTHS[m[2].toLowerCase()]; if (mo != null) found.push(new Date(+m[3], mo, +m[1])); }
    const mdy = /\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d{2})\b/g;
    while ((m = mdy.exec(s))) { const mo = MONTHS[m[1].toLowerCase()]; if (mo != null) found.push(new Date(+m[3], mo, +m[2])); }
    if (!found.length) return null;
    return new Date(Math.max(...found.map((d) => d.getTime())));   // the latest date mentioned is the deadline
  }

  function deadlineStatus(r) {
    const d = deadlineDate(field(r, API_FIELDS.deadline));
    if (!d) return { state: 'unknown', days: null };
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const days = Math.round((d - today) / 86400000);
    return { state: days < 0 ? 'closed' : days <= 14 ? 'soon' : 'open', days };
  }

  // open listings first, newest added first; closed listings last
  function sortOpportunities(list) {
    const rank = (r) => (deadlineStatus(r).state === 'closed' ? 1 : 0);
    return list
      .map((r, i) => ({ r, i }))
      .sort((a, b) => {
        const ra = rank(a.r), rb = rank(b.r);
        if (ra !== rb) return ra - rb;
        const da = field(a.r, API_FIELDS.added), db = field(b.r, API_FIELDS.added);
        if (da !== db) return da < db ? 1 : -1;
        return a.i - b.i;
      })
      .map((x) => x.r);
  }

  function card(r) {
    const id = recordId(r);
    const saved = savedIds().includes(id);
    const title = field(r, API_FIELDS.title) || 'Opportunity';
    const cat = categoryLabel(field(r, API_FIELDS.cat));
    const desc = cleanListingText(field(r, API_FIELDS.caption)) || 'Open the listing to review eligibility and official application information.';
    const org = field(r, API_FIELDS.org);
    const deadline = field(r, API_FIELDS.deadline) || 'See official page';
    const st = deadlineStatus(r);
    const chip = st.state === 'closed' ? '<span class="status-chip closed">Closed</span>'
      : st.state === 'soon' ? '<span class="status-chip soon">Closing soon</span>' : '';

    return `<article class="op-card${st.state === 'closed' ? ' is-closed' : ''}">
      ${scene(r, 'op-card-photo')}
      <div class="op-card-body">
        <div class="card-topline">
          <span class="card-tags"><span class="tag">${escapeHtml(cat)}</span>${chip}</span>
          <span class="mini-wave" aria-hidden="true">〰</span>
        </div>
        <h3><a href="${detailUrl(r)}">${escapeHtml(title)}</a></h3>
        ${org ? `<p class="card-org">${escapeHtml(org)}</p>` : ''}
        <p class="card-description">${escapeHtml(desc.slice(0, 190))}${desc.length > 190 ? '…' : ''}</p>
        <div class="card-meta"><span>◷ ${escapeHtml(deadline)}</span></div>
        <div class="card-actions">
          <a class="text-link" href="${detailUrl(r)}">View opportunity <span aria-hidden="true">→</span></a>
          <button class="save-btn ${saved ? 'saved' : ''}" type="button" data-save="${escapeHtml(id)}" aria-label="${saved ? 'Remove saved opportunity' : 'Save opportunity'}">
            ${saved ? '♥ Saved' : '♡ Save'}
          </button>
        </div>
      </div>
    </article>`;
  }

  function draw(target, rows, empty) {
    if (!target) return;
    resetScenes();
    target.innerHTML = rows.length
      ? rows.map(card).join('')
      : `<div class="empty">${escapeHtml(empty || 'No published opportunities are available yet.')}</div>`;
    bindSaves(target);
  }

  function publicFields(record) {
    const sections = [
      ['Eligibility & eligible countries', cleanListingText(field(record, API_FIELDS.eligibility)), '◎'],
      ['Funding & benefits', cleanListingText(field(record, API_FIELDS.funding)), '✦'],
      ['Required qualifications', cleanListingText(field(record, API_FIELDS.qualifications)), '✓'],
      ['Required documents', cleanListingText(field(record, API_FIELDS.documents)), '▤'],
      ['How to apply', cleanListingText(field(record, API_FIELDS.steps)), '→']
    ];
    const guide = cleanListingText(field(record, API_FIELDS.guide));
    const guideExtra = guide && !generatedGuide(guide) && !guideIsRepeated(guide, sections.map((x) => x[1]))
      ? `<details class="guide-toggle"><summary>Read the full opportunity guide</summary><div class="section-copy">${escapeHtml(guide)}</div></details>`
      : '';
    return sections
      .filter((x) => x[1])
      .map(([label, text, icon]) => `
        <section class="opportunity-section">
          <span class="section-icon" aria-hidden="true">${icon}</span>
          <div>
            <h2>${escapeHtml(label)}</h2>
            <div class="section-copy">${escapeHtml(text)}</div>
          </div>
        </section>`)
      .join('') + guideExtra;
  }

  function renderDetail() {
    const root = $('#detailRoot');
    if (!root) return;

    const p = new URLSearchParams(location.search);
    const id = p.get('id');
    let pathSlug = '';
    const pathMatch = location.pathname.match(/^\/opportunity\/([^/]+)\/?$/i);
    if (pathMatch) {
      try { pathSlug = decodeURIComponent(pathMatch[1]); }
      catch (_) { pathSlug = pathMatch[1]; }
    }
    const querySlug = p.get('slug') || pathSlug;

    const record = state.opportunities.find((r) =>
      (id && recordId(r) === id) || (querySlug && slug(r) === querySlug)
    );

    if (!record) {
      root.innerHTML = '<div class="empty">This opportunity is unavailable or has been closed. <a href="/opportunities/">Browse current opportunities.</a></div>';
      return;
    }

    const title = field(record, API_FIELDS.title) || 'Opportunity details';
    const category = categoryLabel(field(record, API_FIELDS.cat));
    const deadline = field(record, API_FIELDS.deadline) || 'Check the official page';
    const summary = cleanListingText(field(record, ['Webpage Caption', 'Short Caption']));
    const app = safeUrl(field(record, API_FIELDS.apply));
    const official = safeUrl(field(record, API_FIELDS.official));
    const apply = app || official;
    const applyLabel = apply && apply.toLowerCase().startsWith('mailto:') ? 'Email to apply ↗' : 'Apply on official website ↗';
    const source = official
      ? `<a class="source-link" href="${escapeHtml(official)}" target="_blank" rel="noopener noreferrer">Official opportunity page ↗</a>`
      : '';

    resetScenes();

    root.innerHTML = `
      <div class="detail-shell">
        <div class="detail-breadcrumb">
          <a href="/opportunities/">Opportunities</a><span>›</span><span>${escapeHtml(category)}</span>
        </div>
        <section class="detail-hero">
          ${scene(record, 'detail-photo')}
          <div class="detail-hero-shade"></div>
          <div class="detail-hero-copy">
            <span class="tag">${escapeHtml(category)}</span>
            <h1>${escapeHtml(title)}</h1>
            <p class="provider">${escapeHtml(field(record, API_FIELDS.org))}</p>
            ${summary ? `<p class="detail-summary">${escapeHtml(summary)}</p>` : ''}
            <div class="detail-chips">
              <span>◷ ${escapeHtml(deadline)}</span>
              ${deadlineStatus(record).state === 'closed' ? '<span>⚠ Deadline may have passed — check the official page</span>' : deadlineStatus(record).state === 'soon' ? '<span>⏳ Closing soon</span>' : ''}
              <span>✦ HOB opportunity</span>
            </div>
            <div class="detail-hero-actions">
              ${apply
                ? `<a class="btn apply-btn" href="${escapeHtml(apply)}" target="_blank" rel="noopener noreferrer">${applyLabel}</a>`
                : '<span class="btn apply-btn is-disabled" aria-disabled="true">Application link unavailable</span>'}
              <button class="save-btn detail-save ${savedIds().includes(recordId(record)) ? 'saved' : ''}" data-save="${escapeHtml(recordId(record))}">
                ${savedIds().includes(recordId(record)) ? '♥ Saved' : '♡ Save'}
              </button>
            </div>
          </div>
        </section>
        <div class="journey" aria-label="Application journey">
          <div class="journey-step current"><i>01</i><span>Explore</span></div>
          <span class="journey-line"></span>
          <div class="journey-step"><i>02</i><span>Prepare</span></div>
          <span class="journey-line"></span>
          <div class="journey-step"><i>03</i><span>Apply</span></div>
        </div>
        <div class="detail-columns">
          <article class="detail-main">
            ${publicFields(record) || '<div class="empty">More information is available on the official opportunity page.</div>'}
          </article>
          <aside class="detail-side">
            <div class="verified-label">
              <span>✓</span>
              <div>
                <strong>Verified by Hands on Blue</strong>
                <small>This opportunity has been reviewed for accuracy. Always confirm the latest details on the official page before applying.</small>
              </div>
            </div>
            <div class="side-fact">
              <span>Category</span>
              <strong>${escapeHtml(category)}</strong>
            </div>
            ${source}
          </aside>
        </div>
      </div>`;

    document.title = `${title} | HOB Opportunities`;
    const canonical = $('link[rel="canonical"]');
    if (canonical) canonical.href = `${cfg.DOMAIN || location.origin}${detailUrl(record)}`;
    const ogTitle = $('meta[property="og:title"]');
    if (ogTitle) ogTitle.content = `${title} | HOB Opportunities`;
    bindSaves(root);
  }

  function renderOpportunityViews() {
    const all = state.opportunities;

    // Hero trust line: live count of verified listings
    const trust = $('#heroTrust');
    if (trust && all.length) {
      const latest = all.map((r) => field(r, API_FIELDS.added)).filter(Boolean).sort().pop();
      const d = latest ? new Date(latest) : null;
      const when = d && !isNaN(d) ? ` · latest added ${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}` : '';
      const openCount = all.filter((r) => deadlineStatus(r).state !== 'closed').length;
      trust.textContent = `✓ ${openCount} verified opportunities${when}`;
    }

    draw($('#featuredCards'), all.filter((r) => deadlineStatus(r).state !== 'closed').slice(0, 6), 'New verified opportunities will appear here.');
    draw($('#directoryCards'), filteredOpportunities(), 'No opportunities match those filters.');
    draw($('#categoryCards'), filteredOpportunities(), 'No opportunities in this category yet.');
    draw($('#savedCards'), all.filter((r) => savedIds().includes(recordId(r))), 'Save an opportunity and it will appear here.');

    const count = $('#resultsCount');
    if (count) count.textContent = `${filteredOpportunities().length} opportunities found`;

    const categoryHeading = $('#categoryHeading');
    if (categoryHeading) categoryHeading.textContent = new URLSearchParams(location.search).get('name') || 'All categories';

    renderDetail();
  }

  function filteredOpportunities() {
    const q = ($('#dirSearch')?.value || new URLSearchParams(location.search).get('q') || '').trim().toLowerCase();
    const cat = ($('#dirCategory')?.value || new URLSearchParams(location.search).get('name') || '').trim().toLowerCase();
    const country = ($('#dirCountry')?.value || '').trim().toLowerCase();
    const funding = ($('#dirFunding')?.value || '').trim().toLowerCase();

    return state.opportunities.filter((r) => {
      const text = [
        field(r, API_FIELDS.title),
        field(r, API_FIELDS.org),
        field(r, API_FIELDS.cat),
        field(r, ['Webpage Caption', 'Short Caption']),
        field(r, API_FIELDS.eligibility),
        field(r, API_FIELDS.funding)
      ].join(' ').toLowerCase();

      const category = categoryLabel(field(r, API_FIELDS.cat)).toLowerCase();

      return (!q || text.includes(q)) &&
             (!cat || category === categoryLabel(cat).toLowerCase() || text.includes(cat)) &&
             (!country || field(r, API_FIELDS.eligibility).toLowerCase().includes(country)) &&
             (!funding || field(r, API_FIELDS.funding).toLowerCase().includes(funding));
    });
  }

  function storyTitle(r) {
    return field(r, ['Title', 'Story Title', 'Headline', 'Name', 'Beneficiary Name', 'Person Name']) || 'A HOB community story';
  }

  function storyBody(r) {
    return field(r, ['Story', 'Success Story', 'Testimonial', 'Story Text', 'Content', 'Description', 'Outcome', 'Message']);
  }

  // turns **text** into bold; everything else stays plain, safe text
  function formatRich(text) {
    return escapeHtml(text).replace(/\*\*([^*]+?)\*\*/g, '<strong>$1</strong>');
  }

  function storyCard(r) {
    const person = field(r, ['Name', 'Person Name', 'Beneficiary Name', 'Author']);
    const country = field(r, ['Country']);
    const opportunity = field(r, ['Opportunity', 'Opportunity Title', 'Programme', 'Program']);
    const quote = field(r, ['Quote', 'Pull Quote']);
    const body = storyBody(r) || field(r, ['Summary', 'Excerpt']) || 'A story from the HOB community.';
    const alt = field(r, ['Image Alt Text']) || (person ? `Photo of ${person}` : 'HOB community story');
    const photo = scene(r, 'story-photo', alt);          // uses the Image URL column when there is one
    const long = body.length > 340;

    return `<article class="story-card">
      ${photo}
      <div class="story-card-copy">
        <span class="story-mark" aria-hidden="true">“</span>
        <h2>${escapeHtml(storyTitle(r))}</h2>
        ${person ? `<p class="story-byline">${escapeHtml(person)}${country ? ` · ${escapeHtml(country)}` : ''}</p>` : ''}
        ${opportunity ? `<p class="story-opportunity">${escapeHtml(opportunity)}</p>` : ''}
        ${quote ? `<blockquote class="story-quote">“${escapeHtml(quote)}”</blockquote>` : ''}
        <p class="story-text${long ? ' is-clamped' : ''}">${formatRich(body)}</p>
        ${long ? '<button type="button" class="story-toggle" aria-expanded="false">Read more</button>' : ''}
      </div>
    </article>`;
  }

  function sortStories(list) {
    const d = (r) => field(r, ['Date', 'Published Date', 'Date Published', 'Date Added']);
    return list
      .map((r, i) => ({ r, i }))
      .sort((a, b) => {
        const x = d(a.r), y = d(b.r);
        if (x !== y) return x < y ? 1 : -1;          // newest first
        return a.i - b.i;
      })
      .map((o) => o.r);
  }

  function renderStories() {
    const target = $('#storiesCards');
    if (!target) return;
    resetScenes();
    if (state.errors.stories) {
      target.innerHTML = '<div class="empty"><strong>Stories could not be loaded right now.</strong><br>Please try again in a few minutes.</div>';
      return;
    }
    target.innerHTML = state.stories.length
      ? state.stories.map(storyCard).join('')
      : `<div class="empty"><strong>Success stories are coming soon.</strong><br>When published by HOB, they will appear here.</div>`;
    $$('.story-toggle', target).forEach((b) => b.addEventListener('click', () => {
      const p = b.previousElementSibling;
      const open = p.classList.toggle('is-open');
      b.textContent = open ? 'Show less' : 'Read more';
      b.setAttribute('aria-expanded', String(open));
    }));
  }

  function serviceTitle(r) {
    return field(r, ['Title', 'Service Name', 'Name', 'Service']) || 'HOB service';
  }

  function renderServices() {
    const target = $('#servicesCards');
    if (!target) return;
    resetScenes();

    if (state.errors.services) {
      target.innerHTML = '<div class="empty"><strong>Services could not be loaded right now.</strong><br>Please try again in a few minutes.</div>';
      return;
    }

    if (!state.services.length) {
      target.innerHTML = '<div class="empty">No active services are listed yet.</div>';
      return;
    }

    target.innerHTML = state.services.map((r) => {
      const title = serviceTitle(r);
      const desc = field(r, ['Description', 'Summary', 'Details', 'Service Description', 'Content']);
      const url = safeUrl(field(r, ['URL', 'Link', 'Service URL', 'Website']));
      const photo = scene(r, 'service-photo');
      const price = field(r, ['Price', 'Fee', 'Cost']);
      const cta = field(r, ['Button Text', 'Button', 'CTA']) || 'Learn more';
      const priceHtml = price ? `<p class="service-price">${escapeHtml(price)}</p>` : '';

      // Whole card becomes clickable if a URL exists
      if (url) {
        return `
          <a href="${escapeHtml(url)}" class="service-card service-card-link" target="_blank" rel="noopener noreferrer">
            ${photo}
            <div class="service-copy">
              <h2>${escapeHtml(title)}</h2>
              <p>${escapeHtml(desc || 'Learn more about this Hands on Blue service.')}</p>
              ${priceHtml}
              <span class="text-link">${escapeHtml(cta)} <span aria-hidden="true">↗</span></span>
            </div>
          </a>`;
      }

      // No URL – show card without link
      return `
        <article class="service-card">
          ${photo}
          <div class="service-copy">
            <h2>${escapeHtml(title)}</h2>
            <p>${escapeHtml(desc || 'Learn more about this Hands on Blue service.')}</p>
            ${priceHtml}
            <span class="text-link is-disabled">Link coming soon</span>
          </div>
        </article>`;
    }).join('');
  }

  function minuteTitle(r) {
    return field(r, ['Title', 'Headline', 'Name', 'Fact Title', 'News Title']) || 'Blue Minute';
  }

  function minuteDate(r) {
    return field(r, ['Date', 'Published Date', 'Date Published', 'Date Added', 'Timestamp']);
  }

  function minuteBody(r) {
    return field(r, ['Content', 'Fact', 'Body', 'Summary', 'Description', 'News', 'Text', 'Blue Minute'])
      .replace(/\s*Read more:\s*https?:\/\/\S+/gi, '')
      .trim();
  }

  function minuteCard(r) {
    const body = minuteBody(r);
    return `<article class="minute-card">
      <div class="minute-icon" aria-hidden="true">🌊</div>
      <div class="minute-copy">
        <div class="minute-meta">${escapeHtml(minuteDate(r) || 'BLUE MINUTE')}</div>
        <h2>${escapeHtml(minuteTitle(r))}</h2>
        <p>${escapeHtml(body || 'A new ocean fact or story from HOB.')}</p>
      </div>
    </article>`;
  }

  function renderMinutes() {
    const target = $('#minutesCards');
    if (!target) return;
    const items = state.blueMinutes.length ? state.blueMinutes : LOCAL_FACTS;
    target.innerHTML = items.map(minuteCard).join('');
  }

  function nextBlueMinute() {
    const feed = state.blueMinutes.length ? state.blueMinutes : LOCAL_FACTS;
    const day = Math.floor(Date.now() / 86400000);
    let cursor = 0;
    try {
      cursor = Number(localStorage.getItem('hobBlueMinuteCursor') || 0) || 0;
      localStorage.setItem('hobBlueMinuteCursor', String(cursor + 1));
    } catch (_) {}
    return feed[((day + cursor) % feed.length + feed.length) % feed.length];
  }

  function showBlueMinute(dialog, item) {
    dialog.querySelector('.blue-minute-title').textContent = minuteTitle(item);
    dialog.querySelector('.blue-minute-fact').textContent = minuteBody(item);
    if (!dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    }
  }

  function setupBlueMinuteDialog() {
    let dialog = $('#blueMinuteDialog');
    if (!dialog || !$('.blue-minute-modal', dialog)) {
      if (dialog) dialog.remove();
      dialog = document.createElement('dialog');
      dialog.id = 'blueMinuteDialog';
      dialog.className = 'blue-minute-dialog';
      dialog.innerHTML = `
        <div class="blue-minute-modal">
          <button class="blue-minute-close" type="button" aria-label="Close">×</button>
          <span class="blue-minute-kicker">HOB · BLUE MINUTE</span>
          <h2 class="blue-minute-title"></h2>
          <p class="blue-minute-fact"></p>
          <p class="blue-minute-note">A little ocean knowledge, shared by Hands on Blue.</p>
        </div>`;
      document.body.appendChild(dialog);
    }

    dialog.querySelector('.blue-minute-close').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });

    $$('[data-blue-minute]').forEach((button) => {
      button.addEventListener('click', async () => {
        button.disabled = true;
        let items = state.blueMinutes;
        if (!items.length) {
          try {
            items = await fetchFeed('blueminutes');
            state.blueMinutes = items;
          } catch (_) {
            items = [];
          }
        }
        if (!items.length) state.blueMinutes = [];
        showBlueMinute(dialog, nextBlueMinute());
        button.disabled = false;
      });
    });

    const isHome = location.pathname === '/' || location.pathname === '/index.html';
    if (isHome) {
      const openOnce = () => {
        try {
          if (sessionStorage.getItem('hobBlueMinuteShown')) return;
          sessionStorage.setItem('hobBlueMinuteShown', '1');
        } catch (_) {}
        showBlueMinute(dialog, nextBlueMinute());
      };
      window.hobOpenBlueMinuteWhenReady = openOnce;
    }
  }

  // Header logo: swirl + "HANDS ON BLUE" words, set here so every page matches without editing each HTML file
  function setupBrand() {
    const link = $('.site-header a[href="/"]');
    if (!link) return;
    link.className = 'brand brand--ready';
    link.setAttribute('aria-label', 'HOB Opportunities, home');
    link.innerHTML = '<img class="brand-logo" src="/assets/hob-opportunities-logo.png?v=20261220-logo2" alt="HOB Opportunities by Hands on Blue">';
  }

  function setupNav() {
    const nav = $('#navLinks');
    if (nav) {
      nav.innerHTML = `
        <a href="/opportunities/">Browse</a>
        <a href="/category/">Categories</a>
        <a href="/services/">Services</a>
        <a href="/blue-minutes/">Blue Minutes</a>
        <a href="/stories/">Success Stories</a>
        <a href="/saved/">Saved</a>
        <a href="/submit/">Submit</a>
        <a class="btn small" href="/contact/">Contact HOB</a>`;
      nav.classList.add('nav-ready');
      const active = location.pathname;
      $$('a', nav).forEach((a) => {
        if (a.getAttribute('href') === active) a.setAttribute('aria-current', 'page');
      });
    }

    const menu = $('#menuToggle');
    if (menu && nav) {
      menu.addEventListener('click', () => {
        const open = nav.classList.toggle('open');
        menu.setAttribute('aria-expanded', String(open));
      });
    }

    $$('#year').forEach((el) => (el.textContent = String(new Date().getFullYear())));
  }

  function setupFooter() {
    const footer = $('footer.site-footer');
    if (!footer) return;
    footer.classList.add('footer-ready');

    footer.innerHTML = `
      <div class="wrap">
        <div class="footer-grid">
          <div>
            <a class="brand footer-brand" href="/">
              <img class="brand-logo" src="/assets/hob-opportunities-logo-light.png?v=20261220-logo2" alt="HOB Opportunities by Hands on Blue">
            </a>
            <p>Discover opportunities for growth, connected to a healthier blue world.</p>
          </div>
          <div>
            <h3>Explore</h3>
            <div class="footer-links">
              <a href="/opportunities/">All opportunities</a>
              <a href="/category/">Browse categories</a>
              <a href="/services/">Services</a>
              <a href="/submit/">Submit an opportunity</a>
            </div>
          </div>
          <div>
            <h3>Ocean & community</h3>
            <div class="footer-links">
              <a href="/stories/">Success stories</a>
              <a href="/blue-minutes/">Blue Minutes</a>
              <a href="/about/">About HOB</a>
              <a href="/contact/">Contact</a>
            </div>
          </div>
        </div>
        <section class="newsletter-signup">
          <div>
            <span class="eyebrow">HOB NOTES</span>
            <h2>Good opportunities, straight to your inbox.</h2>
            <p>Sign up for occasional updates from Hands on Blue. We’ll only use your email for HOB updates.</p>
          </div>
          <form data-newsletter-form>
            <label class="sr-only" for="newsletterEmail">Email address</label>
            <input id="newsletterEmail" name="email" type="email" autocomplete="email" placeholder="Your email address" required>
            <input class="hp" type="text" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
            <label class="newsletter-consent">
              <input type="checkbox" name="consent" required> I agree to receive email updates from HOB.
            </label>
            <button class="btn" type="submit">Subscribe</button>
            <p class="newsletter-status" aria-live="polite"></p>
          </form>
        </section>
        <div class="copyright">
          <span>© <span id="year"></span> HOB Opportunities</span>
          <span>Confirm opportunity details with the official provider.</span>
        </div>
      </div>`;

    const year = $('#year', footer);
    if (year) year.textContent = String(new Date().getFullYear());
  }

  function setupFilters() {
    ['#dirSearch', '#dirCategory', '#dirCountry', '#dirFunding'].forEach((sel) => {
      const el = $(sel);
      if (el) el.addEventListener(el.tagName === 'INPUT' ? 'input' : 'change', renderOpportunityViews);
    });

    const q = new URLSearchParams(location.search).get('q');
    if (q && $('#dirSearch')) $('#dirSearch').value = q;

    const name = new URLSearchParams(location.search).get('name');
    if (name && $('#dirCategory')) $('#dirCategory').value = categoryLabel(name);

    const form = $('#homeSearch');
    if (form) {
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        location.href = `/opportunities/?q=${encodeURIComponent($('#homeSearchInput')?.value || '')}`;
      });
    }
  }

  function setupNewsletter() {
    $$('[data-newsletter-form]').forEach((form) => {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const status = $('.newsletter-status', form);
        const button = $('button[type="submit"]', form);
        const email = $('input[name="email"]', form)?.value.trim();
        const consent = $('input[name="consent"]', form)?.checked;
        const trap = $('input[name="website"]', form)?.value || '';
        if (trap) { form.reset(); if (status) status.textContent = 'Thanks — you’re on the list.'; return; }   // spam trap

        if (!email || !consent) {
          if (status) status.textContent = 'Enter your email and confirm consent to subscribe.';
          return;
        }
        if (!cfg.API_URL) {
          if (status) status.textContent = 'Newsletter signup is temporarily unavailable.';
          return;
        }

        button.disabled = true;
        if (status) status.textContent = 'Sending…';

        try {
          await fetch(cfg.API_URL, {
            method: 'POST',
            mode: 'no-cors',
            headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
            body: JSON.stringify({ email, consent: true, website: trap, source: 'HOB website newsletter' })
          });
          form.reset();
          if (status) status.textContent = 'Thanks — you’re on the list. We’ll only use your email for HOB updates.';
        } catch (_) {
          if (status) status.textContent = 'We could not send that just now. Please try again later.';
        } finally {
          button.disabled = false;
        }
      });
    });
  }

  // ---- Homepage hero slider: photos slide across behind the headline; dots jump to a slide ----
  // Add more wide photos to this list (at least 1920px across; for Unsplash links use w=1920).
  // With only one image the hero stays static, exactly as it is now.
  const HERO_IMAGES = [
    'https://images.unsplash.com/photo-1779122626135-5efe7112ad24?w=1920&auto=format&fit=crop&q=70&ixlib=rb-4.1.0&ixid=NHwxMjA3fDA%3D',
    'https://images.unsplash.com/photo-1584306758710-7b452b379187?w=1920&auto=format&fit=crop&q=70',
    'https://images.unsplash.com/photo-1568785629399-0cd9324febdf?w=1920&auto=format&fit=crop&q=70'
  ];

  function imageUrl(raw) {
    return safeUrl(raw);
  }

  function cssUrl(u) {
    return String(u).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/[\n\r]/g, '');
  }

  const HERO_COPY = [
    {
      eyebrow: 'A platform by Hands on Blue',
      title: 'Global opportunities for a healthier blue world.',
      text: 'Discover scholarships, grants, fellowships, blue economy jobs and more from trusted sources.'
    },
    {
      eyebrow: 'Funding and learning',
      title: 'Find scholarships and grants that fit your next step.',
      text: 'Browse verified funding opportunities from trusted providers around the world.'
    },
    {
      eyebrow: 'Careers in the blue economy',
      title: 'Build a career that protects our oceans.',
      text: 'Explore jobs, internships and fellowships in the blue economy.'
    }
  ];

  function setupHeroSlider() {
    const hero = $('.hero');
    const urls = HERO_IMAGES.map(imageUrl).filter(Boolean);
    if (!hero || urls.length < 2) return;
    const n = urls.length, delay = 6000;
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    hero.classList.add('hero--slider');

    const copyEls = {
      eyebrow: $('.hero-grid .eyebrow', hero),
      title: $('.hero-grid h1', hero),
      text: $('.hero-grid h1 ~ p', hero)
    };
    const copyList = Object.values(copyEls).filter(Boolean);
    copyList.forEach((el) => el.classList.add('hero-copy'));
    let lastCopy = 0, copyTimer = null;

    function setCopy(i) {
      const c = HERO_COPY[i];
      if (!c || !copyEls.title || i === lastCopy) return;
      lastCopy = i;
      copyList.forEach((el) => el.classList.add('hero-copy-out'));   // fade out
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => {
        if (copyEls.eyebrow) copyEls.eyebrow.textContent = c.eyebrow;
        copyEls.title.textContent = c.title;
        if (copyEls.text) copyEls.text.textContent = c.text;
        copyList.forEach((el) => el.classList.remove('hero-copy-out')); // fade in
      }, 300);
    }

    const view = document.createElement('div'); view.className = 'hero-slides'; view.setAttribute('aria-hidden', 'true');
    const track = document.createElement('div'); track.className = 'hero-track';
    urls.concat(urls[0]).forEach((u) => {            // the extra copy of slide 1 makes the loop seamless
      const s = document.createElement('div'); s.className = 'hero-slide';
      s.style.backgroundImage = `url('${cssUrl(u)}')`; track.appendChild(s);
    });
    view.appendChild(track); hero.insertBefore(view, hero.firstChild);

    const dots = document.createElement('div'); dots.className = 'hero-dots';
    dots.setAttribute('role', 'group'); dots.setAttribute('aria-label', 'Hero image slides');
    const buttons = urls.map((_, i) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'hero-dot';
      b.setAttribute('aria-label', `Show image ${i + 1} of ${n}`);
      b.addEventListener('click', () => { if (!busy) { go(i); restart(); } });
      dots.appendChild(b); return b;
    });
    hero.appendChild(dots);

    let index = 0, busy = false, timer = null;

    // Pause / play control (accessibility)
    let paused = false;
    if (!reduce) {
      const pauseBtn = document.createElement('button');
      pauseBtn.type = 'button';
      pauseBtn.className = 'hero-pause';
      pauseBtn.innerHTML = '❚❚';
      pauseBtn.setAttribute('aria-label', 'Pause slideshow');
      pauseBtn.addEventListener('click', () => {
        paused = !paused;
        pauseBtn.innerHTML = paused ? '▶' : '❚❚';
        pauseBtn.setAttribute('aria-label', paused ? 'Play slideshow' : 'Pause slideshow');
        if (paused) stop(); else start();
      });
      dots.appendChild(pauseBtn);
    }

    function paint() {
      buttons.forEach((b, i) => {
        const on = i === index % n;
        b.classList.toggle('is-active', on);
        if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
      });
      setCopy(index % n);
    }
    function go(i, instant) {
      index = i;
      track.style.transition = instant ? 'none' : '';
      track.style.transform = `translateX(-${index * 100}%)`;
      if (instant) { void track.offsetWidth; track.style.transition = ''; }
      paint();
    }
    function next() {
      if (busy) return;
      if (index >= n - 1) {                           // slide on to the copy of slide 1, then jump back to the real one
        busy = true; go(n);
        setTimeout(() => { go(0, true); busy = false; }, 1000);
      } else go(index + 1);
    }
    function prev() {
      if (busy) return;
      if (index <= 0) go(n, true);                    // jump to the copy first, then slide back one
      go(index - 1);
    }
    function start() { if (!reduce && !paused && !timer) timer = setInterval(next, delay); }
    function stop() { clearInterval(timer); timer = null; }
    function restart() { stop(); start(); }

    hero.addEventListener('mouseenter', stop); hero.addEventListener('mouseleave', start);
    hero.addEventListener('focusin', stop); hero.addEventListener('focusout', start);
    document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); else start(); });
    let x0 = null;                                    // swipe on phones
    hero.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
    hero.addEventListener('touchend', (e) => {
      if (x0 == null) return;
      const dx = e.changedTouches[0].clientX - x0; x0 = null;
      if (Math.abs(dx) < 50) return;
      if (dx < 0) next(); else prev();
      restart();
    });
    go(0, true); start();
  }

  // ---- Skeleton placeholders: grey shimmering cards appear instantly while the data loads ----
  const sk = (cls) => `<div class="sk ${cls}"></div>`;
  function skeletonHtml(kind, n) {
    const lines = (...c) => c.map((x) => sk('sk-line ' + x)).join('');
    const one = {
      op: `<article class="op-card sk-card" aria-hidden="true">${sk('sk-photo op-card-photo')}<div class="op-card-body">${sk('sk-chip')}${lines('h22 w80', 'w50', '', '', 'w70')}</div></article>`,
      story: `<article class="story-card sk-card" aria-hidden="true">${sk('sk-photo story-photo')}<div class="story-card-copy">${lines('h22 w60', 'w40', '', '', '', 'w70')}</div></article>`,
      service: `<article class="service-card sk-card" aria-hidden="true">${sk('sk-photo service-photo')}<div class="service-copy">${lines('h22 w70', '', '', 'w50')}</div></article>`,
      minute: `<article class="minute-card sk-card" aria-hidden="true">${sk('sk-icon')}<div class="minute-copy" style="flex:1">${lines('w40', 'h22 w70', '', 'w80')}</div></article>`
    };
    if (kind === 'detail') return `<div class="detail-shell" aria-hidden="true">${sk('sk-hero')}${sk('sk-block')}${sk('sk-block')}${sk('sk-block')}</div>`;
    return Array.from({ length: n }, () => one[kind]).join('');
  }

  function showSkeletons() {
    const fresh = (type) => { const c = cacheGet(type); return !!(c && Date.now() - c.t < CACHE_MS); };
    const put = (sel, kind, n, type) => {
      const el = $(sel);
      if (!el || fresh(type)) return;   // saved copy exists: the real cards draw immediately
      el.innerHTML = '<span class="sr-only" role="status">Loading…</span>' + skeletonHtml(kind, n);
    };
    put('#featuredCards', 'op', 6, 'opportunities');
    put('#directoryCards', 'op', 6, 'opportunities');
    put('#categoryCards', 'op', 6, 'opportunities');
    put('#savedCards', 'op', 3, 'opportunities');
    put('#storiesCards', 'story', 4, 'stories');
    put('#servicesCards', 'service', 4, 'services');
    put('#minutesCards', 'minute', 4, 'blueminutes');
    const d = $('#detailRoot');
    if (d && !fresh('opportunities')) d.innerHTML = skeletonHtml('detail');
  }

  async function init() {
    document.body.dataset.page = location.pathname.split('/').filter(Boolean)[0] || 'home';
    const safe = (fn) => { try { fn(); } catch (e) { console.error(fn.name + ' failed', e); } };
    safe(showSkeletons);
    safe(setupBrand);
    safe(setupNav);
    safe(setupFooter);
    safe(setupBlueMinuteDialog);
    safe(setupFilters);
    safe(setupNewsletter);
    safe(setupHeroSlider);

    const isHome = location.pathname === '/' || location.pathname === '/index.html';
    const wantsMinutes = !!($('#minutesCards') || isHome);
    const wantsOps = !!($('#featuredCards') || $('#directoryCards') || $('#categoryCards') || $('#savedCards') || $('#detailRoot'));
    const wantsStories = !!$('#storiesCards');
    const wantsServices = !!$('#servicesCards');

    // start every request at the same time instead of one after another
    const load = (type, key) => fetchFeed(type).catch((e) => { state.errors[key] = e.message; return null; });
    const jobs = [];

    if (wantsMinutes) {
      jobs.push(load('blueminutes', 'blueMinutes').then((data) => {
        state.blueMinutes = data || [];
        renderMinutes();
        if (isHome && window.hobOpenBlueMinuteWhenReady) {
          let seen = false;
          try { seen = !!sessionStorage.getItem('hobBlueMinuteShown'); } catch (_) {}
          if (!seen) window.setTimeout(window.hobOpenBlueMinuteWhenReady, 900);
        }
      }));
    }

    if (wantsOps) {
      jobs.push(load('opportunities', 'opportunities').then((data) => {
        if (data) state.opportunities = sortOpportunities(data);
        if (!data) {
          const n = '<div class="notice">Opportunity listings are temporarily unavailable. Please try again soon.</div>';
          ['#featuredCards', '#directoryCards', '#categoryCards', '#savedCards', '#detailRoot'].forEach((s) => {
            const el = $(s);
            if (el) el.innerHTML = n;
          });
        } else {
          renderOpportunityViews();
        }
      }));
    }

    if (wantsStories) {
      jobs.push(load('stories', 'stories').then((data) => {
        state.stories = data ? sortStories(data) : [];
        renderStories();
      }));
    }

    if (wantsServices) {
      jobs.push(load('services', 'services').then((data) => {
        state.services = data || [];
        renderServices();
      }));
    }

    await Promise.all(jobs.map((j) => j.catch((e) => console.error('Section failed', e))));
  }

  document.addEventListener('DOMContentLoaded', init);
})();