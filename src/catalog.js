'use strict';
const { openProducts } = require('./steam-catalog');
const APP = 2399830;
const BASE = 2399831;

// Steam AppID, separate Windows depot (if any), Chinese label, English label.
// A DLC AppID is not necessarily its depot ID. Never derive an install from this list.
const products = [
  [APP, BASE, '游戏本体（孤岛）', 'Base game (The Island)'],
  [2827030, 2827030, '中心岛', 'The Center'],
  [2849450, 2849450, '焦土', 'Scorched Earth'],
  [3059650, 3059650, '畸变', 'Aberration'],
  [3349320, 3349320, '灭绝', 'Extinction'],
  [3483400, 3483400, '阿斯特莱奥斯', 'Astraeos'],
  [3583650, 3583650, '失落殖民地', 'Lost Colony'],
  [3675020, 3675020, '仙境', 'Ragnarok'],
  [3982310, 3982310, '瓦尔盖罗', 'Valguero'],
  [4558470, 4558470, '创世纪 第一部', 'Genesis Part 1'],
  [4558490, 4558490, '龙之国度', 'Dragontopia'],
  [2881150, null, '鲍勃的奇闻异事', "Bob's Tall Tales"],
  [2972680, null, '神奇驯兽 · 火焰狮', 'Fantastic Tames · Pyromane'],
  [3282470, null, '神奇驯兽 · 恐惧梦魇', 'Fantastic Tames · Dreadmare'],
  [3571730, null, '方舟动画系列 109 服装包', 'Animated Series 109-Costumes Pack'],
  [3720100, null, '失落殖民地扩展通行证', 'Lost Colony Expansion Pass'],
  [3720200, null, '神奇驯兽 · 幼龙', 'Fantastic Tames · Drakelings'],
  [3982300, null, '神奇驯兽 · 远古巨爪', 'Fantastic Tames · Elderclaw'],
  [4558480, null, '命运之潮', 'Tides of Fortune'],
  [4558510, null, '神奇驯兽 第一季', 'Fantastic Tames Season 1'],
  [5524540, null, '银河战争', 'Galaxy Wars'],
].map(([owner, id, zh, en]) => ({ owner, id, zh, en }));
const valid = (id) => Number.isInteger(id) && id > 0 && id <= 0xffffffff;
const clean = (value) => typeof value === 'string'
  ? value.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/gu, '').trim().slice(0, 120) : '';

function linkedIds(base) {
  const ids = String(base?.extended?.listofdlc || '').split(',').map(Number);
  for (const depot of Object.values(base?.depots || {})) ids.push(Number(depot?.dlcappid));
  return [...new Set(ids.filter((id) => valid(id) && id !== APP))].slice(0, 256);
}

function depotIds(info, owner, fromBase) {
  const ids = [];
  for (const [key, d] of Object.entries(info?.depots || {})) {
    if (!valid(+key) || !d || d.depotfromapp) continue;
    if ((fromBase || d.dlcappid) && Number(d.dlcappid) !== owner) continue;
    if (d.config?.oslist && !String(d.config.oslist).toLowerCase().split(',').includes('windows')) continue;
    ids.push(+key);
  }
  return ids;
}

// Build presentation data separately from the InstalledDepots records used by the patch engine.
function mergeCatalog(seed, installed, get) {
  const base = get(APP);
  const ids = new Set([...seed.map((v) => v.owner), ...linkedIds(base), ...installed.map((d) => d.owner)]);
  const result = [];
  const seen = new Set();
  for (const owner of ids) {
    if (!valid(owner)) continue;
    const known = seed.filter((r) => r.owner === owner);
    const app = owner === APP ? base : get(owner);
    const parent = Number(app?.extended?.dlcforappid || app?.common?.parent);
    const validApp = app && (!app.appid || +app.appid === owner) && (!parent || parent === APP) &&
      (!app.common?.type || String(app.common.type).toLowerCase() === 'dlc');
    const info = validApp ? app : null;
    const common = info?.common;
    const original = products.find((r) => r.owner === owner);
    const en = original?.en || clean(common?.name_localized?.english) || clean(common?.name) || known[0]?.en;
    const zh = original?.zh || clean(common?.name_localized?.schinese) ||
      (known[0]?.zh !== known[0]?.en && known[0]?.zh) || en;
    const remote = owner === APP ? [BASE] :
      [...depotIds(info, owner, false), ...depotIds(base, owner, true)];
    const current = installed.filter((d) => d.owner === owner && owner !== APP).map((d) => d.id);
    const list = new Set([...(remote.length ? remote : known.map((r) => r.id)), ...current]);
    list.delete(null);
    const titles = { zh: zh || 'DLC ' + owner, en: en || 'DLC ' + owner };
    for (const id of list) {
      if (seen.has(id)) continue;
      seen.add(id);
      const depotName = clean(info?.depots?.[id]?.name) || clean(base?.depots?.[id]?.name);
      result.push({ id, owner, ...(depotName && titles.en === 'DLC ' + owner
        ? { en: depotName, zh: depotName } : titles) });
    }
    if (!list.size) {
      result.push({ id: null, owner, ...titles, unknown: !original && !info && (known[0]?.unknown ?? true) });
    }
  }
  for (const d of installed) {
    if (seen.has(d.id)) continue;
    const name = clean(base?.depots?.[d.id]?.name) || seed.find((r) => r.id === d.id)?.en;
    result.push({ id: d.id, owner: d.owner, zh: name || '内容库 ' + d.id, en: name || 'Depot ' + d.id });
  }
  return result;
}

function localCatalog(g, onBase) {
  let cache;
  try {
    if (g.steam) cache = openProducts(g.steam);
    return mergeCatalog(products, g.depots, (id) => {
      const data = cache?.get(id);
      if (id === APP) onBase?.(data);
      return data;
    });
  } catch {
    return mergeCatalog(products, g.depots, () => undefined);
  } finally {
    cache?.close();
  }
}

async function enrichCatalog(rows, installed, apps, client) {
  // Reuse the authorized PICS response. Only ask for public product details
  // when an unfamiliar DLC is announced. Never fetch manifests or files here.
  const base = apps[APP]?.appinfo;
  const missing = linkedIds(base).filter((id) => !apps[id]?.appinfo &&
    !rows.some((row) => row.owner === id && !row.unknown && row.en !== 'DLC ' + id));
  let extra, timer;
  if (missing.length) {
    try {
      const response = await Promise.race([
        client.getProductInfo(missing, [], false),
        new Promise((resolve) => { timer = setTimeout(resolve, 3500); }),
      ]);
      extra = response?.apps;
    } catch {
      // Optional public labels are independent of the verified update plan.
    } finally {
      clearTimeout(timer);
    }
  }
  try {
    return mergeCatalog(rows, installed, (id) => apps[id]?.appinfo || extra?.[id]?.appinfo);
  } catch {
    return rows;
  }
}

module.exports = { APP, BASE, products, localCatalog, mergeCatalog, enrichCatalog };
