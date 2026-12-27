const STORAGE_KEY_API = 'cutbrief_api_key';
const STORAGE_KEY_PROVIDER = 'cutbrief_provider';
const STORAGE_KEY_BRIEFS = 'cutbrief_saved_briefs';

const state = {
  ytData: null,
  minerResult: null,
  hookResult: null,
  blueprintResult: null,
  previewMode: 'mobile',
  previewTheme: 'light',
  savedBriefs: JSON.parse(localStorage.getItem(STORAGE_KEY_BRIEFS) || '[]'),
};

const $ = (id) => document.getElementById(id);

function showBanner(msg, isError = false) {
  const el = $('status-banner');
  el.textContent = msg;
  el.classList.toggle('error', isError);
  el.classList.remove('hidden');
}

function hideBanner() {
  $('status-banner').classList.add('hidden');
}

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function getAuthPayload() {
  const apiKey = localStorage.getItem(STORAGE_KEY_API) || '';
  const provider = localStorage.getItem(STORAGE_KEY_PROVIDER) || 'auto';
  return {
    api_key: apiKey || null,
    provider: provider === 'auto' ? null : provider,
  };
}

function switchTab(tabName) {
  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === `tab-${tabName}`);
  });
  if (tabName === 'saved') renderSavedBriefs();
}

document.querySelectorAll('.nav-tab').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

async function apiPost(path, body) {
  const resp = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data.detail || `Request failed (${resp.status})`);
  }
  return data;
}

// --- TAB 1: COMMENT MINER ---
async function handleFetchYouTube() {
  const url = $('yt-url').value.trim();
  if (!url) {
    showBanner('Paste a YouTube video URL first.', true);
    return null;
  }
  hideBanner();
  const btn = $('btn-fetch-yt');
  btn.disabled = true;
  btn.textContent = 'Fetching...';
  try {
    const data = await apiPost('/api/youtube/inspect', { url, comment_limit: 50 });
    state.ytData = data;
    $('yt-thumb').src = data.thumbnail_url;
    $('yt-title').textContent = data.title;
    $('yt-channel').textContent = data.channel;
    $('yt-stats').textContent = `${data.comment_count} comments loaded | Transcript: ${data.transcript ? 'Found' : 'Not available'}`;
    $('yt-preview-card').classList.remove('hidden');
    $('miner-meta').textContent = `Ready: ${data.comment_count} comments`;

    if (!$('hook-title').value.trim()) {
      $('hook-title').value = data.title;
      updatePreviewTitle();
    }
    if (data.thumbnail_url) {
      $('sim-thumb-img').src = data.thumbnail_url;
    }
    return data;
  } catch (err) {
    showBanner(err.message, true);
    return null;
  } finally {
    btn.disabled = false;
    btn.textContent = 'Fetch video & comments';
  }
}

async function handleRunMiner() {
  hideBanner();
  if (!state.ytData) {
    const fetched = await handleFetchYouTube();
    if (!fetched) return;
  }
  const btn = $('btn-run-miner');
  btn.disabled = true;
  btn.textContent = 'Analyzing...';
  try {
    const auth = getAuthPayload();
    const res = await apiPost('/api/ai/comment-miner', {
      video_title: state.ytData.title,
      channel_name: state.ytData.channel,
      business_niche: $('biz-niche').value.trim() || 'B2B service',
      transcript: state.ytData.transcript || '',
      comments: state.ytData.comments || [],
      ...auth,
    });
    renderMinerResults(res);
  } catch (err) {
    showBanner(err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Analyze audience & ideas';
  }
}

function renderMinerResults(res) {
  state.minerResult = res;
  $('miner-summary').textContent = res.summary || '';

  $('miner-questions').innerHTML = (res.viewer_questions || [])
    .map(
      (q) => `
      <div class="item-box">
        <strong>${escapeHtml(q.question)} <span class="tag">${escapeHtml(q.frequency)}</span></strong>
        <p class="muted">${escapeHtml(q.opportunity)}</p>
      </div>`
    )
    .join('');

  $('miner-pains').innerHTML = (res.pain_points || [])
    .map(
      (p) => `
      <div class="item-box">
        <strong>${escapeHtml(p.pain)}</strong>
        <p class="muted">${escapeHtml(p.quote_signal)}</p>
      </div>`
    )
    .join('');

  $('miner-ideas').innerHTML = (res.next_videos || [])
    .map(
      (idea, idx) => `
      <div class="idea-card">
        <div>
          <span class="tag">${escapeHtml(idea.format || 'Short-form')}</span>
          <h4 class="mt-8">${escapeHtml(idea.title)}</h4>
          <p class="muted">${escapeHtml(idea.angle)}</p>
          <p class="mt-8"><strong>Hook:</strong> ${escapeHtml(idea.opening_hook)}</p>
        </div>
        <div class="row-actions">
          <button type="button" class="btn btn-outline" onclick="sendIdeaToHook(${idx})">Test in hook lab</button>
          <button type="button" class="btn btn-primary" onclick="sendIdeaToBlueprint(${idx})">Build 5s blueprint</button>
        </div>
      </div>`
    )
    .join('');

  $('miner-results').classList.remove('hidden');
}

window.sendIdeaToHook = (idx) => {
  const idea = state.minerResult?.next_videos?.[idx];
  if (!idea) return;
  $('hook-title').value = idea.title || '';
  $('hook-script').value = idea.opening_hook || '';
  updatePreviewTitle();
  switchTab('hook');
};

window.sendIdeaToBlueprint = (idx) => {
  const idea = state.minerResult?.next_videos?.[idx];
  if (!idea) return;
  $('bp-topic').value = idea.title || '';
  $('bp-hook').value = idea.opening_hook || '';
  $('bp-notes').value = idea.angle || '';
  switchTab('blueprint');
};

// --- TAB 2: HOOK & THUMBNAIL LAB ---
function updatePreviewTitle() {
  const val = $('hook-title').value.trim();
  const count = val.length;
  $('title-char-count').textContent = `${count} / 55 chars`;
  $('sim-title-text').textContent = val || 'Your video title appears here';
  $('title-truncation-note').textContent =
    count > 55
      ? `Warning: ${count} characters may truncate on mobile feeds. Aim for 55 or fewer.`
      : 'Fits cleanly on mobile and desktop feeds.';
}

$('hook-title').addEventListener('input', updatePreviewTitle);

$('thumb-url').addEventListener('input', (e) => {
  const v = e.target.value.trim();
  if (v) $('sim-thumb-img').src = v;
});

$('thumb-upload').addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    $('sim-thumb-img').src = String(reader.result || '');
  };
  reader.readAsDataURL(file);
});

document.querySelectorAll('[data-preview-mode]').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.previewMode = btn.dataset.previewMode;
    document.querySelectorAll('[data-preview-mode]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    $('feed-preview-box').className = `feed-preview ${state.previewMode} ${state.previewTheme}`;
  });
});

document.querySelectorAll('[data-preview-theme]').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.previewTheme = btn.dataset.previewTheme;
    document.querySelectorAll('[data-preview-theme]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    $('feed-preview-box').className = `feed-preview ${state.previewMode} ${state.previewTheme}`;
  });
});

async function handleRunHookLab() {
  const title = $('hook-title').value.trim();
  const script = $('hook-script').value.trim();
  if (!title || !script) {
    showBanner('Enter both a video title and your opening 30-second script.', true);
    return;
  }
  hideBanner();
  const btn = $('btn-run-hook');
  btn.disabled = true;
  btn.textContent = 'Auditing...';
  try {
    const res = await apiPost('/api/ai/hook-lab', {
      title,
      opening_script: script,
      business_goal: $('hook-goal').value.trim() || 'Get leads',
      ...getAuthPayload(),
    });
    renderHookResults(res);
  } catch (err) {
    showBanner(err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Run retention & hook audit';
  }
}

function renderHookResults(res) {
  state.hookResult = res;
  const s = res.scores || {};
  $('hook-scores').innerHTML = [
    ['Overall score', `${res.overall_score ?? 0}/100`],
    ['Curiosity gap', `${s.curiosity_gap ?? 0}/100`],
    ['Clarity', `${s.clarity ?? 0}/100`],
    ['Speed to value', `${s.speed_to_value ?? 0}/100`],
  ]
    .map(
      ([label, val]) => `
      <div class="score-card">
        <div class="muted">${label}</div>
        <div class="score-val">${escapeHtml(val)}</div>
      </div>`
    )
    .join('');

  $('hook-risks').innerHTML = (res.drop_risks || [])
    .map(
      (r) => `
      <div class="item-box">
        <strong><span class="tag">${escapeHtml(r.second_range)}</span> ${escapeHtml(r.issue)}</strong>
        <p class="muted">Fix: ${escapeHtml(r.fix)}</p>
      </div>`
    )
    .join('');

  $('hook-titles').innerHTML = (res.title_rewrites || [])
    .map(
      (t, idx) => `
      <div class="item-box">
        <strong>${escapeHtml(t.title)}</strong>
        <p class="muted">${escapeHtml(t.reason)}</p>
        <button type="button" class="btn btn-outline mt-8" onclick="applyTitleRewrite(${idx})">Preview this title</button>
      </div>`
    )
    .join('');

  $('hook-rewrites').innerHTML = (res.hook_rewrites || [])
    .map(
      (h, idx) => `
      <div class="idea-card">
        <div>
          <span class="tag">${escapeHtml(h.style)}</span>
          <p class="mt-8"><strong>Spoken hook:</strong> ${escapeHtml(h.spoken_hook)}</p>
          <p class="muted mt-8"><strong>First 3s visual:</strong> ${escapeHtml(h.first_visual)}</p>
        </div>
        <button type="button" class="btn btn-primary" onclick="sendHookToBlueprint(${idx})">Send to 5s blueprint</button>
      </div>`
    )
    .join('');

  $('hook-results').classList.remove('hidden');
}

window.applyTitleRewrite = (idx) => {
  const t = state.hookResult?.title_rewrites?.[idx];
  if (!t) return;
  $('hook-title').value = t.title;
  updatePreviewTitle();
};

window.sendHookToBlueprint = (idx) => {
  const h = state.hookResult?.hook_rewrites?.[idx];
  if (!h) return;
  $('bp-topic').value = $('hook-title').value.trim();
  $('bp-hook').value = h.spoken_hook;
  $('bp-notes').value = `First 3s visual: ${h.first_visual}`;
  switchTab('blueprint');
};

// --- TAB 3: 5-SECOND EDITING BLUEPRINT ---
async function handleRunBlueprint() {
  const topic = $('bp-topic').value.trim();
  if (!topic) {
    showBanner('Enter a video topic first.', true);
    return;
  }
  hideBanner();
  const btn = $('btn-run-blueprint');
  btn.disabled = true;
  btn.textContent = 'Building blueprint...';
  try {
    const res = await apiPost('/api/ai/blueprint', {
      topic,
      hook: $('bp-hook').value.trim(),
      script_or_notes: $('bp-notes').value.trim(),
      format_type: $('bp-format').value,
      ...getAuthPayload(),
    });
    renderBlueprintResults(res);
  } catch (err) {
    showBanner(err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Generate 5s editing blueprint';
  }
}

function renderBlueprintResults(res) {
  state.blueprintResult = res;
  $('bp-result-title').textContent = `${res.project_title || 'Editing Blueprint'} (${res.target_duration || '45s'})`;
  $('bp-pacing-rule').textContent = res.pacing_rule || '';
  $('bp-cta-text').textContent = res.cta_end_screen || '';

  $('bp-beats-body').innerHTML = (res.beats || [])
    .map(
      (b) => `
      <tr>
        <td class="mono-sm">${escapeHtml(b.timecode)}</td>
        <td><span class="tag">${escapeHtml(b.goal)}</span></td>
        <td>${escapeHtml(b.spoken_line)}</td>
        <td><strong>${escapeHtml(b.on_screen_text)}</strong></td>
        <td>${escapeHtml(b.visual_broll)}</td>
        <td class="muted">${escapeHtml(b.sfx_and_cut)}</td>
      </tr>`
    )
    .join('');

  $('blueprint-results').classList.remove('hidden');
}

function blueprintToMarkdown(bp) {
  const lines = [
    `# ${bp.project_title} (${bp.target_duration})`,
    '',
    `Pacing rule: ${bp.pacing_rule}`,
    '',
    '| Timecode | Goal | Spoken line | On-screen text | Visual / B-roll | SFX & cut |',
    '| --- | --- | --- | --- | --- | --- |',
    ...(bp.beats || []).map(
      (b) =>
        `| ${b.timecode} | ${b.goal} | ${b.spoken_line} | ${b.on_screen_text} | ${b.visual_broll} | ${b.sfx_and_cut} |`
    ),
    '',
    `End screen CTA: ${bp.cta_end_screen}`,
  ];
  return lines.join('\n');
}

$('btn-copy-md').addEventListener('click', async () => {
  if (!state.blueprintResult) return;
  await navigator.clipboard.writeText(blueprintToMarkdown(state.blueprintResult));
  showBanner('Markdown brief copied to clipboard.');
});

$('btn-download-csv').addEventListener('click', () => {
  const bp = state.blueprintResult;
  if (!bp) return;
  const rows = [
    ['Timecode', 'Goal', 'Spoken line', 'On-screen text', 'Visual / B-roll', 'SFX & cut'],
    ...(bp.beats || []).map((b) => [
      b.timecode,
      b.goal,
      b.spoken_line,
      b.on_screen_text,
      b.visual_broll,
      b.sfx_and_cut,
    ]),
  ];
  const csv = rows
    .map((r) => r.map((v) => `"${String(v ?? '').replaceAll('"', '""')}"`).join(','))
    .join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${(bp.project_title || 'cutbrief').toLowerCase().replace(/\s+/g, '-')}.csv`;
  a.click();
});

$('btn-save-brief').addEventListener('click', () => {
  if (!state.blueprintResult) return;
  state.savedBriefs.unshift({
    id: Date.now(),
    savedAt: new Date().toLocaleDateString(),
    blueprint: state.blueprintResult,
  });
  localStorage.setItem(STORAGE_KEY_BRIEFS, JSON.stringify(state.savedBriefs));
  updateSavedCount();
  showBanner('Brief saved to this browser.');
});

function updateSavedCount() {
  $('saved-count').textContent = String(state.savedBriefs.length);
}

function renderSavedBriefs() {
  const root = $('saved-list');
  if (state.savedBriefs.length === 0) {
    root.innerHTML = '<div class="card muted">No saved briefs yet. Build a 5s editing blueprint and click Save brief.</div>';
    return;
  }
  root.innerHTML = state.savedBriefs
    .map(
      (item, idx) => `
      <div class="idea-card">
        <div>
          <span class="tag">${escapeHtml(item.savedAt)}</span>
          <h4 class="mt-8">${escapeHtml(item.blueprint.project_title)}</h4>
          <p class="muted">${(item.blueprint.beats || []).length} beats | ${escapeHtml(item.blueprint.target_duration)}</p>
        </div>
        <div class="row-actions">
          <button type="button" class="btn btn-primary" onclick="loadSavedBrief(${idx})">Open</button>
          <button type="button" class="btn btn-outline" onclick="deleteSavedBrief(${idx})">Delete</button>
        </div>
      </div>`
    )
    .join('');
}

window.loadSavedBrief = (idx) => {
  const item = state.savedBriefs[idx];
  if (!item) return;
  renderBlueprintResults(item.blueprint);
  switchTab('blueprint');
};

window.deleteSavedBrief = (idx) => {
  state.savedBriefs.splice(idx, 1);
  localStorage.setItem(STORAGE_KEY_BRIEFS, JSON.stringify(state.savedBriefs));
  updateSavedCount();
  renderSavedBriefs();
};

// --- SAMPLE DEMO DATA ---
$('btn-demo').addEventListener('click', () => {
  hideBanner();
  $('yt-url').value = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
  $('biz-niche').value = 'Home service & B2B contractors';
  renderMinerResults({
    summary: 'Viewers want proof of real job costs and fast before-and-after results without long intros.',
    viewer_questions: [
      { question: 'How much does a full roof replacement cost in 2026?', frequency: 'High', opportunity: 'Break down 3 price tiers in 45 seconds to capture buyer leads.' },
      { question: 'How long does installation take if it rains?', frequency: 'Medium', opportunity: 'Show a time-lapse of your crew tarping and finishing on schedule.' },
    ],
    pain_points: [
      { pain: 'Contractors hide pricing until a 1-hour sales call', quote_signal: '18 comments asked why no price range was shown.' },
      { pain: 'Slow talking-head intros before showing the work', quote_signal: 'Viewers skipped the first 25 seconds.' },
    ],
    next_videos: [
      {
        title: 'What a $14,000 Roof Looks Like vs $22,000',
        angle: 'Side-by-side material and labor breakdown builds instant buyer trust.',
        opening_hook: 'This roof cost 14,000 dollars, and this one next door cost 22,000. Here is the exact difference.',
        format: 'Short-form',
      },
      {
        title: '3 Signs Your Roofer Is Overcharging You',
        angle: 'Protects homeowners from bad quotes and positions your company as honest.',
        opening_hook: 'If a contractor hands you a quote without these three line items, walk away.',
        format: 'Short-form',
      },
    ],
  });

  $('hook-title').value = 'What a $14,000 Roof Looks Like vs $22,000';
  $('hook-script').value = 'This roof cost 14,000 dollars, and this one next door cost 22,000. Here is the exact difference in materials and warranty.';
  updatePreviewTitle();

  renderHookResults({
    overall_score: 86,
    scores: { curiosity_gap: 88, clarity: 92, speed_to_value: 84, visual_trigger: 80 },
    drop_risks: [
      { second_range: '0-5s', issue: 'Needs immediate visual split-screen of both roofs.', fix: 'Place $14K left and $22K right on frame 1.' },
      { second_range: '15-20s', issue: 'Listing shingle specs verbally loses attention.', fix: 'Show a close-up of the shingle thickness with bold text.' },
    ],
    title_rewrites: [
      { title: '$14,000 Roof vs $22,000 Roof: What Changes?', reason: 'Shorter and puts the price contrast first.' },
    ],
    hook_rewrites: [
      { style: 'Proof', spoken_hook: 'This roof cost 14,000 dollars, and the one behind me cost 22,000. Look at the ridge vent.', first_visual: 'Split-screen drone shot of both roofs with price tags.' },
    ],
  });

  renderBlueprintResults({
    project_title: '$14K vs $22K Roof Breakdown',
    target_duration: '45s',
    pacing_rule: 'Cut every 2.5 seconds. Keep on-screen text to 4 words max.',
    beats: [
      { timecode: '00:00 - 00:05', goal: 'Hook', spoken_line: 'This roof cost 14,000 dollars, and this one cost 22,000.', on_screen_text: '$14K vs $22K Roof', visual_broll: 'Split-screen drone shot of both houses', sfx_and_cut: 'Cash register chime + hard cut' },
      { timecode: '00:05 - 00:15', goal: 'Contrast', spoken_line: 'The cheaper roof uses 3-tab shingles that curl in 12 years.', on_screen_text: '3-Tab: 12-Year Life', visual_broll: 'Close-up of curled shingle edge', sfx_and_cut: 'Whoosh + 10% punch-in' },
      { timecode: '00:15 - 00:30', goal: 'Proof', spoken_line: 'The 22,000 option includes architectural shingles and ridge ventilation.', on_screen_text: 'Architectural + Vent', visual_broll: 'Crew installing ridge vent on roof', sfx_and_cut: 'Nail gun tap + J-cut' },
      { timecode: '00:30 - 00:45', goal: 'CTA', spoken_line: 'Comment QUOTE and we will send your roof estimate in 24 hours.', on_screen_text: 'Comment QUOTE', visual_broll: 'Host pointing down at comment box', sfx_and_cut: 'Pop SFX + clean fade' },
    ],
    cta_end_screen: 'Comment QUOTE for a 24-hour roof breakdown.',
  });
  showBanner('Sample workflow loaded across all three tabs.');
});

// --- SETTINGS MODAL ---
$('btn-settings').addEventListener('click', () => {
  $('cfg-apikey').value = localStorage.getItem(STORAGE_KEY_API) || '';
  $('cfg-provider').value = localStorage.getItem(STORAGE_KEY_PROVIDER) || 'auto';
  $('settings-modal').classList.remove('hidden');
});

$('btn-close-settings').addEventListener('click', () => {
  $('settings-modal').classList.add('hidden');
});

$('btn-save-settings').addEventListener('click', () => {
  localStorage.setItem(STORAGE_KEY_API, $('cfg-apikey').value.trim());
  localStorage.setItem(STORAGE_KEY_PROVIDER, $('cfg-provider').value);
  $('settings-modal').classList.add('hidden');
  showBanner('API key saved in this browser.');
});

$('btn-clear-settings').addEventListener('click', () => {
  localStorage.removeItem(STORAGE_KEY_API);
  localStorage.removeItem(STORAGE_KEY_PROVIDER);
  $('cfg-apikey').value = '';
  $('settings-modal').classList.add('hidden');
  showBanner('API key cleared.');
});

$('btn-fetch-yt').addEventListener('click', handleFetchYouTube);
$('btn-run-miner').addEventListener('click', handleRunMiner);
$('btn-run-hook').addEventListener('click', handleRunHookLab);
$('btn-run-blueprint').addEventListener('click', handleRunBlueprint);

// Init
updateSavedCount();
updatePreviewTitle();
fetch('/api/config')
  .then((r) => r.json())
  .then((cfg) => {
    if (cfg.syncut_booking_url) {
      $('synccut-cta').href = cfg.syncut_booking_url;
      $('bp-hire-syncut').href = cfg.syncut_booking_url;
    }
  })
  .catch(() => {});
