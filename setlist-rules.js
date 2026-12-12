// =====================================================================
// setlist-rules.js · 默认歌单、换歌规则推演与智能点歌解析引擎
// =====================================================================

function makeComboKey(showId, songName) {
    return `${showId}::${songName.trim()}`;
}

function parseComboKey(key) {
    const idx = key.indexOf('::');
    if (idx === -1) return { showId: '', song: key };
    return { showId: key.slice(0, idx), song: key.slice(idx + 2) };
}

function getComboMeta(showId, songName) {
    const key = makeComboKey(showId, songName);
    const raw = state.comboMeta[key] || {};
    const now = Date.now();
    const isSnoozed = Boolean(raw.snoozeUntil && raw.snoozeUntil > now);
    return {
        status: raw.status || 'pending',
        snoozeUntil: raw.snoozeUntil || null,
        isSnoozed,
        highlight: raw.highlight || '',
        isPriority: Boolean(raw.isPriority)
    };
}

function updateComboMeta(showId, songName, patch) {
    const key = makeComboKey(showId, songName);
    const prev = state.comboMeta[key] || { status: 'pending', snoozeUntil: null, highlight: '', isPriority: false };
    state.comboMeta[key] = { ...prev, ...patch };
}

// 获取某场的结构化点歌元数据 map: songName -> { order, zone, isOnline }
function getShowRequestInfo(showId, songName) {
    const reqList = state.showRequests[showId] || [];
    return reqList.find(r => r.song === songName) || null;
}

function formatSongWithRequestTag(showId, songName) {
    const info = getShowRequestInfo(showId, songName);
    if (!info) return `《${songName}》`;
    const tags = [`点歌${info.order}`];
    if (info.zone) tags.push(`${info.zone}区`);
    if (info.isOnline) tags.push('网选');
    return `[${tags.join('·')}] 《${songName}》`;
}

// 规则推演 + 专属微调 + 本场点歌列表合并
function getEffectiveSetlistForShow(showId) {
    let list = [];
    if (state.showOverrides[showId] && Array.isArray(state.showOverrides[showId].customList)) {
        list = [...state.showOverrides[showId].customList];
    } else {
        const showIdx = state.shows.findIndex(s => s.id === showId);
        const showNumber = showIdx + 1;
        list = [...state.baseSongs];

        state.rules.forEach(rule => {
            if (rule.enabled === false) return;
            const startOk = showNumber >= (rule.startShowIndex || 1);
            const endOk = !rule.endShowIndex || showNumber <= rule.endShowIndex;
            if (!startOk || !endOk) return;

            if (rule.type === 'replace') {
                list = list.map(s => (s === rule.targetSong ? rule.replacementSong : s));
            } else if (rule.type === 'add') {
                if (rule.targetSong && !list.includes(rule.targetSong)) {
                    list.push(rule.targetSong);
                }
            } else if (rule.type === 'remove') {
                list = list.filter(s => s !== rule.targetSong);
            }
        });
    }

    // 合并本场结构化点歌
    const reqList = state.showRequests[showId] || [];
    reqList.forEach(r => {
        if (r.song && !list.includes(r.song)) {
            list.push(r.song);
        }
    });

    return list;
}

// 智能点歌文本解析：
// 支持：a女鞋(+意外) b绅士 意外（清唱副歌）
// 1. 提取括号内的纯文本作为亮点/连点加唱备注（不含括号）
// 2. 识别前后缀方位 A/B/C/D（未知留空）
// 3. 第 1、2 首默认非网选，第 3 首起默认勾选网选
function parseSmartRequestInput(rawText, existingCount = 0) {
    const tokens = [];
    let buf = '';
    let depth = 0;

    for (let i = 0; i < rawText.length; i++) {
        const ch = rawText[i];
        if (ch === '(' || ch === '（') {
            depth++;
            buf += ch;
        } else if (ch === ')' || ch === '）') {
            depth = Math.max(0, depth - 1);
            buf += ch;
        } else if (depth === 0 && /[\s,，、;；\n\r]/.test(ch)) {
            if (buf.trim()) tokens.push(buf.trim());
            buf = '';
        } else {
            buf += ch;
        }
    }
    if (buf.trim()) tokens.push(buf.trim());

    const parsed = [];
    tokens.forEach(tok => {
        let cleaned = tok.replace(/^(点歌[:：]?|点歌\d+[:：]?)/i, '').trim();
        if (!cleaned) return;

        // 提取中英文括号内的纯文本（不包含括号）
        let extractedNote = '';
        cleaned = cleaned.replace(/[（(]([^()（）]+)[)）]/g, (_, inner) => {
            extractedNote = inner.trim();
            return '';
        }).trim();

        // 提取方位 A/B/C/D（未知留空）
        let zone = '';
        const prefixMatch = cleaned.match(/^([ABCDabcd])区?\s*(.+)$/);
        const suffixMatch = cleaned.match(/^(.+?)\s*([ABCDabcd])区?$/);
        if (prefixMatch) {
            zone = prefixMatch[1].toUpperCase();
            cleaned = prefixMatch[2].trim();
        } else if (suffixMatch) {
            cleaned = suffixMatch[1].trim();
            zone = suffixMatch[2].toUpperCase();
        }

        cleaned = cleaned.replace(/^[《<【「]+|[》>】」]+$/g, '').trim();
        if (!cleaned) return;

        const order = existingCount + parsed.length + 1;
        const isOnline = order >= 3; // 第 3 首起默认网选

        parsed.push({
            song: cleaned,
            order,
            zone,
            isOnline,
            extractedNote
        });
    });

    return parsed;
}

// 统计历史场次中最常点的 Top 10 歌曲
function getRecentTopRequestedSongs() {
    const freq = {};
    Object.values(state.showRequests || {}).forEach(list => {
        if (!Array.isArray(list)) return;
        list.forEach(item => {
            if (item.song) {
                freq[item.song] = (freq[item.song] || 0) + 1;
            }
        });
    });

    const sorted = Object.entries(freq)
        .sort((a, b) => b[1] - a[1])
        .map(entry => entry[0]);

    const fallbackSeeds = ['女鞋', '绅士', '意外', '方圆几里', '迟迟', '洛城', '野心', '渡', '其实', '认真的雪'];
    fallbackSeeds.forEach(name => {
        if (!sorted.includes(name) && sorted.length < 10) {
            sorted.push(name);
        }
    });

    return sorted.slice(0, 10);
}

function getAllDrawableCombos(scopeShows = null) {
    const targetShows = Array.isArray(scopeShows) ? scopeShows : state.shows;
    const combos = [];
    targetShows.forEach(show => {
        const idx = state.shows.findIndex(s => s.id === show.id);
        const songs = getEffectiveSetlistForShow(show.id);
        songs.forEach(song => {
            const meta = getComboMeta(show.id, song);
            const isEligibleStatus = meta.status === 'pending' || meta.status === 'clip';
            if (isEligibleStatus && !meta.isSnoozed) {
                combos.push({
                    showId: show.id,
                    showIndex: idx + 1,
                    showTitle: show.title,
                    song,
                    comboKey: makeComboKey(show.id, song),
                    meta,
                    reqInfo: getShowRequestInfo(show.id, song)
                });
            }
        });
    });
    return combos;
}

function getActiveScopeShows() {
    if (state.useAllShowsPool) return state.shows;
    const validIds = (state.focusShowIds || []).filter(id => state.shows.some(s => s.id === id));
    if (validIds.length > 0) {
        return state.shows.filter(s => validIds.includes(s.id));
    }
    return state.shows;
}

function extractStopStationName(showTitle) {
    const noDate = String(showTitle || '').replace(/^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}\s*/, '').trim();
    const stationMatch = noDate.match(/^([^\s]+?站)/);
    if (stationMatch) return stationMatch[1];
    const firstToken = noDate.split(/\s+/)[0];
    return firstToken || noDate;
}

function autoLockLatestStopGroup(triggerSave = false) {
    if (!state.shows.length) {
        state.focusShowIds = [];
        return;
    }
    const latestShow = state.shows[state.shows.length - 1];
    const stationName = extractStopStationName(latestShow.title);
    const matched = state.shows.filter(s => extractStopStationName(s.title) === stationName);
    state.focusShowIds = matched.length > 0 ? matched.map(s => s.id) : [latestShow.id];
    state.useAllShowsPool = false;

    if (triggerSave) {
        saveState();
        renderFocusBannerAndInventory();
        renderFocusShowsChips();
        updateDrawMetrics();
        showToast(`已自动锁定最新站次：${stationName}（${state.focusShowIds.length} 场）`, 'success');
    }
}

function selectRecentNShowsForFocus(n) {
    if (!state.shows.length) return;
    const slice = state.shows.slice(-n);
    state.focusShowIds = slice.map(s => s.id);
    state.useAllShowsPool = false;
    saveState();
    renderFocusBannerAndInventory();
    renderFocusShowsChips();
    updateDrawMetrics();
    showToast(`已锁定最近 ${slice.length} 场作为主推池`, 'success');
}

function getActiveSnoozedCombos() {
    const list = [];
    const scopeShows = getActiveScopeShows();
    scopeShows.forEach(show => {
        const idx = state.shows.findIndex(s => s.id === show.id);
        const songs = getEffectiveSetlistForShow(show.id);
        songs.forEach(song => {
            const meta = getComboMeta(show.id, song);
            if (meta.isSnoozed && (meta.status === 'pending' || meta.status === 'clip')) {
                list.push({
                    showId: show.id,
                    showIndex: idx + 1,
                    showTitle: show.title,
                    song,
                    meta
                });
            }
        });
    });
    return list;
}
