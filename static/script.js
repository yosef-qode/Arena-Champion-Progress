document.addEventListener("DOMContentLoaded", async () => {
    await loadChampionData();
    await loadProgressFromServer();
    renderChampions();
    updateStats();
});

// Champion data comes from Riot's Data Dragon. The version is read when the page loads,
// so a new patch appears without editing this file.
const DDRAGON = 'https://ddragon.leagueoflegends.com';
const CHAMPION_CACHE_KEY = 'arena.championCache';
const CHAMPION_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

let champions = [];
let ownedChampions = new Set();
let currentFilter = 'all';
let searchTerm = '';

function readChampionCache() {
    try {
        const raw = localStorage.getItem(CHAMPION_CACHE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || !Array.isArray(parsed.champions) || parsed.champions.length === 0) return null;
        return parsed;
    } catch (err) {
        return null;
    }
}

function writeChampionCache(version, list) {
    try {
        localStorage.setItem(CHAMPION_CACHE_KEY, JSON.stringify({
            version,
            fetchedAt: Date.now(),
            champions: list
        }));
    } catch (err) {
        console.warn('Could not cache champion data:', err);
    }
}

async function fetchLatestVersion() {
    const res = await fetch(`${DDRAGON}/api/versions.json`);
    if (!res.ok) throw new Error(`versions.json returned ${res.status}`);
    const versions = await res.json();
    if (!Array.isArray(versions) || versions.length === 0) throw new Error('versions.json was empty');
    return versions[0];
}

async function fetchChampionList(version) {
    const res = await fetch(`${DDRAGON}/cdn/${version}/data/en_US/champion.json`);
    if (!res.ok) throw new Error(`champion.json returned ${res.status}`);
    const data = await res.json();
    const list = Object.values(data.data || {}).map(c => ({
        name: c.name,
        icon: `${DDRAGON}/cdn/${version}/img/champion/${c.id}.png`
    }));
    if (list.length === 0) throw new Error('champion.json had no champions');
    list.sort((a, b) => a.name.localeCompare(b.name, 'en'));
    return { version: data.version || version, champions: list };
}

function showDataNotice(message, tone) {
    const el = document.getElementById('loadError');
    if (!el) return;
    el.textContent = message;
    el.dataset.tone = tone || 'warning';
    el.hidden = false;
}

async function loadChampionData() {
    const cached = readChampionCache();
    const cacheIsFresh = cached && (Date.now() - (cached.fetchedAt || 0)) < CHAMPION_CACHE_TTL_MS;

    if (cacheIsFresh) {
        champions = cached.champions;
        return;
    }

    try {
        const version = await fetchLatestVersion();
        const result = await fetchChampionList(version);
        champions = result.champions;
        writeChampionCache(result.version, result.champions);
    } catch (err) {
        console.error('Failed to load champion data:', err);
        if (cached) {
            champions = cached.champions;
            showDataNotice(`Riot data did not load. Showing champions cached from patch ${cached.version}.`, 'note');
        } else {
            champions = [];
            showDataNotice('Could not load champion data from Riot. Check your connection, then reload the page.', 'warning');
        }
    }
}

async function loadProgressFromServer() {
    try {
        const res = await fetch('/api/load_progress');
        if (!res.ok) throw new Error('Failed to fetch');
        const data = await res.json();
        ownedChampions = new Set(data.champions || []);
    } catch (err) {
        console.error('⚠️ Error loading progress:', err);
        ownedChampions = new Set();
    }
}

async function saveProgressToServer() {
    try {
        const champions = Array.from(ownedChampions);
        await fetch('/api/save_progress', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ champions })
        });
    } catch (err) {
        console.error('⚠️ Error saving progress:', err);
    }
}

function createChampionItem(champion) {
    const isOwned = ownedChampions.has(champion.name);
    return `
        <button type="button" class="champion-item ${isOwned ? 'owned' : ''}"
                data-champion="${champion.name}" aria-pressed="${isOwned}" aria-label="${champion.name}">
            <img src="${champion.icon}" alt="" class="champion-icon"
                 onerror="this.onerror=null; const tile = this.parentElement; this.remove(); if (tile) tile.classList.add('icon-missing');">
            <span class="champion-name">${champion.name}</span>
        </button>
    `;
}

function getFilteredChampions() {
    const term = searchTerm.toLowerCase();
    let filtered = champions.filter(c => c.name.toLowerCase().includes(term));
    if (currentFilter === 'won') filtered = filtered.filter(c => ownedChampions.has(c.name));
    if (currentFilter === 'notyet') filtered = filtered.filter(c => !ownedChampions.has(c.name));
    return filtered;
}
function renderChampions() {
    const grid = document.getElementById('championsGrid');
    const noResults = document.getElementById('noResults');
    const filtered = getFilteredChampions();

    if (!grid) return;

    if (filtered.length === 0) {
        grid.innerHTML = '';
        if (noResults) noResults.style.display = champions.length === 0 ? 'none' : 'block';
        return;
    }

    if (noResults) noResults.style.display = 'none';
    grid.innerHTML = filtered.map(createChampionItem).join('');

    grid.querySelectorAll('.champion-item').forEach(item => {
        item.addEventListener('click', handleChampionClick);
    });

    updateStats();
}

function handleChampionClick(e) {
    const championItem = e.currentTarget;
    const champion = championItem.dataset.champion;

    if (ownedChampions.has(champion)) {
        ownedChampions.delete(champion);
        championItem.classList.remove('owned');
        championItem.setAttribute('aria-pressed', 'false');
    } else {
        ownedChampions.add(champion);
        championItem.classList.add('owned');
        championItem.setAttribute('aria-pressed', 'true');

        championItem.classList.add('just-selected');
        setTimeout(() => championItem.classList.remove('just-selected'), 1000);
    }

    saveProgressToServer();
    updateStats();
}

function updateStats() {
    const total = champions.length;
    const owned = ownedChampions.size;
    const missing = Math.max(total - owned, 0);
    const percent = total > 0 ? Math.round((owned / total) * 100) : 0;

    document.getElementById('totalCount').textContent = total;
    document.getElementById('ownedCount').textContent = owned;
    document.getElementById('missingCount').textContent = missing;
    document.getElementById('progressText').textContent = `${percent}% Complete ✅`;
    document.getElementById('progressFill').style.transform = `scaleX(${percent / 100})`;
}

document.querySelectorAll('.filter-tab').forEach(tab => {
    tab.addEventListener('click', e => {
        document.querySelectorAll('.filter-tab').forEach(t => t.classList.remove('active'));
        e.target.classList.add('active');
        currentFilter = e.target.dataset.filter;
        renderChampions();
    });
});
const searchBoxes = document.querySelectorAll('#searchInput, #searchInputTop');

searchBoxes.forEach(input => {
    input.addEventListener('input', e => {
        searchTerm = e.target.value;
        renderChampions();

        searchBoxes.forEach(other => {
            if (other !== e.target) other.value = e.target.value;
        });
    });
});
// Reset Progress Button
document.getElementById('resetProgress').addEventListener('click', function() {
    if (confirm('Are you sure you want to reset all your progress? This cannot be undone!')) {
        fetch('/api/reset_progress', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            }
        })
        .then(response => response.json())
        .then(data => {
            if (data.success) {
                alert('Progress reset successfully!');
                location.reload(); // Reload the page to show updated progress
            } else {
                alert('Error resetting progress: ' + (data.error || 'Unknown error'));
            }
        })
        .catch(error => {
            console.error('Error:', error);
            alert('Failed to reset progress. Please try again.');
        });
    }
});
