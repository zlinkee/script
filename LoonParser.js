var mode = $resourceType;
var keep = "";
var drop = "";
var wipe = "";
var name = "";
var rank = "";
var sort = "";
var flag = false;
var ua   = false;
var note = false;
var tidy = false;

function param() {
    var args = $argument;
    if (!args) return;
    keep = args.keep != null ? String(args.keep) : keep;
    drop = args.drop != null ? String(args.drop) : drop;
    wipe = args.wipe != null ? String(args.wipe) : wipe;
    name = args.name != null ? String(args.name) : name;
    rank = args.rank != null ? String(args.rank) : rank;
    sort = args.sort != null ? String(args.sort) : sort;
    note = args.note === true || args.note === "true";
    ua = args.ua === true || args.ua === "true";
    flag = args.flag === true || args.flag === "true";
    tidy = args.tidy === true || args.tidy === "true";
}

function request(cb) {
    var raw = String($resource || "");
    if (ua && mode === 1 && $resourceUrl) {
        $httpClient.get(
            {
                url: String($resourceUrl),
                headers: {
                    "User-Agent": "Shadowrocket/3218 CFNetwork/3860.600.12 Darwin/25.5.2 iPhone18,2",
                    "Cache-Control": "no-cache"
                }
            },
            function (_fault, _state, reply) {
                var res = reply != null && String(reply).length > 0 ? String(reply) : raw;
                cb(res, true);
            }
        );
    } else {
        cb(raw, false);
    }
}

function base64(content) {
    if (!content) return "";
    var str = String(content).replace(/^\uFEFF/, "").trim();
    if (!str) return "";
    var b64 = str.replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
    if (!/^[A-Za-z0-9+/=]+$/.test(b64) || b64.length % 4 === 1) return str;
    while (b64.length % 4 !== 0) b64 += "=";
    try {
        var bin = atob(b64);
        var buf = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
        return new TextDecoder("utf-8", { fatal: false }).decode(buf).replace(/^\uFEFF/, "");
    } catch (_) {
        return str;
    }
}

function decodeName(s) {
    if (!s) return "";
    try { return decodeURIComponent(s.replace(/\+/g, "%20")).trim(); } catch (_) { return s.trim(); }
}

function parseShareLines(decodedText) {
    var list = [];
    if (!decodedText) return list;
    var schemeRe = /^[A-Za-z0-9+.-]+:\/\//;
    var lines = decodedText.split(/\r?\n/);
    for (var i = 0; i < lines.length; i++) {
        var line = lines[i].trim();
        if (!line || /^(?:#|\/\/|;)/.test(line) || !schemeRe.test(line)) continue;
        var hash = line.lastIndexOf("#");
        if (hash > -1) {
            list.push({ kind: "share", line: line, rawName: decodeName(line.slice(hash + 1)), hasHash: true, hashIndex: hash });
            continue;
        }
        var qIdx = line.indexOf("?");
        if (qIdx > -1) {
            var m = line.slice(qIdx + 1).match(/(?:^|&)(?:remark|remarks|ps)=([^&]*)/i);
            if (m && m[1]) {
                list.push({ kind: "share", line: line, rawName: decodeName(m[1]), hasHash: false, hashIndex: -1 });
                continue;
            }
        }
        list.push({ kind: "share", line: line, rawName: "", hasHash: false, hashIndex: -1 });
    }
    return list;
}

function parsePlainLines(decodedText) {
    var list = [];
    if (!decodedText) return list;
    var schemeRe = /^[A-Za-z0-9+.-]+:\/\//;
    var fastOpenRe = /(?:^|,)\s*fast-open(?:\s*=|,|$)/i;
    var lines = decodedText.split(/\r?\n/);
    for (var i = 0; i < lines.length; i++) {
        var line = lines[i].trim();
        if (!line || /^(?:#|\/\/|;)/.test(line) || schemeRe.test(line)) continue;
        var eq = line.indexOf("=");
        if (eq > 0 && fastOpenRe.test(line)) {
            var left = line.slice(0, eq).trim();
            var right = line.slice(eq + 1).trim();
            if (left && right) list.push({ kind: "plain", rawName: left, body: right });
        }
    }
    return list;
}

var FLAG_SEQ_RE = /(?:\uD83C[\uDDE6-\uDDFF]){2}/g;
var INVALID_NODE_TOKENS = ["官网", "流量", "到期", "有效", "地址"];
var TW_CODE_RE = /(^|[^a-zA-Z])tw([^a-zA-Z]|$)/i;

function hasFlagSeq(text) { return /(?:\uD83C[\uDDE6-\uDDFF]){2}/.test(String(text || "")); }
function extractFlags(text) { var m = String(text || "").match(/(?:\uD83C[\uDDE6-\uDDFF]){2}/g); return m ? m.join("") : ""; }

function isInvalidNodeName(text) {
    var s = String(text || "");
    if (!s) return false;
    for (var i = 0; i < INVALID_NODE_TOKENS.length; i++) if (s.indexOf(INVALID_NODE_TOKENS[i]) > -1) return true;
    return false;
}

function isTaiwanNodeName(text) {
    var s = String(text || "");
    return !!s && (s.indexOf("台湾") > -1 || TW_CODE_RE.test(s));
}

function replaceTaiwanFlag(text) {
    var s = String(text || "");
    if (!isTaiwanNodeName(s) || !hasFlagSeq(s)) return s;
    return s.replace(/(?:\uD83C[\uDDE6-\uDDFF]){2}/g, "🇨🇳");
}

function syncEntryName(entry, nextName) {
    entry.rawName = nextName;
    if (entry.kind === "share") {
        var enc = encodeURIComponent(nextName);
        if (entry.hasHash) entry.line = entry.line.slice(0, entry.hashIndex + 1) + enc;
        else { entry.line = entry.line + "#" + enc; entry.hasHash = true; entry.hashIndex = entry.line.lastIndexOf("#"); }
    }
}

function sanitizeEntries(entries) {
    if (!entries || !entries.length) return [];
    var filtered = [];
    for (var i = 0; i < entries.length; i++) {
        var item = entries[i];
        var rawN = String(item.rawName || "").trim();
        if (isInvalidNodeName(rawN)) continue;
        if (rawN) {
            var fixedName = replaceTaiwanFlag(rawN);
            if (fixedName !== rawN) syncEntryName(item, fixedName);
        }
        filtered.push(item);
    }
    return filtered;
}

var REGION_DEFS = [
    { key: "JP", label: "日本", tokens: ["日本", "JP"] },
    { key: "HK", label: "香港", tokens: ["香港", "HK"] },
    { key: "TW", label: "台湾", tokens: ["台湾", "TW"] },
    { key: "KR", label: "韩国", tokens: ["韩国", "KR"] },
    { key: "SG", label: "新加坡", tokens: ["新加坡", "SG"] },
    { key: "US", label: "美国", tokens: ["美国", "US"] },
    { key: "UK", label: "英国", tokens: ["英国", "UK"] },
    { key: "DE", label: "德国", tokens: ["德国", "DE"] },
    { key: "FR", label: "法国", tokens: ["法国", "FR"] },
    { key: "CA", label: "加拿大", tokens: ["加拿大", "CA"] },
    { key: "AU", label: "澳大利亚", tokens: ["澳大利亚", "AU"] },
    { key: "NL", label: "荷兰", tokens: ["荷兰", "NL"] },
    { key: "IN", label: "印度", tokens: ["印度", "IN"] },
    { key: "TH", label: "泰国", tokens: ["泰国", "TH"] },
    { key: "MY", label: "马来西亚", tokens: ["马来西亚", "MY"] },
    { key: "VN", label: "越南", tokens: ["越南", "VN"] },
    { key: "PH", label: "菲律宾", tokens: ["菲律宾", "PH"] },
    { key: "ID", label: "印度尼西亚", tokens: ["印度尼西亚", "ID"] },
    { key: "RU", label: "俄罗斯", tokens: ["俄罗斯", "RU"] },
    { key: "TR", label: "土耳其", tokens: ["土耳其", "TR"] },
    { key: "BR", label: "巴西", tokens: ["巴西", "BR"] },
    { key: "AR", label: "阿根廷", tokens: ["阿根廷", "AR"] },
    { key: "CH", label: "瑞士", tokens: ["瑞士", "CH"] },
    { key: "SE", label: "瑞典", tokens: ["瑞典", "SE"] },
    { key: "AE", label: "阿联酋", tokens: ["阿联酋", "AE"] }
];

function detectRegion(rawTitle) {
    var text = String(rawTitle || "");
    if (!text) return null;
    var lower = text.toLowerCase();
    for (var i = 0; i < REGION_DEFS.length; i++) {
        var def = REGION_DEFS[i];
        for (var k = 0; k < def.tokens.length; k++) {
            var tok = def.tokens[k];
            if (/[^\x00-\x7f]/.test(tok)) { if (text.indexOf(tok) > -1) return def; }
            else if (new RegExp("(^|[^a-zA-Z])" + tok + "([^a-zA-Z]|$)", "i").test(lower)) return def;
        }
    }
    return null;
}

function padNum(n, width) {
    var s = String(n);
    while (s.length < width) s = "0" + s;
    return s;
}

function tidyEntries(entries) {
    if (!tidy || !entries || !entries.length) return entries;
    var groups = {}, groupOrder = [], others = [];
    for (var i = 0; i < entries.length; i++) {
        var item = entries[i], def = detectRegion(item.rawName);
        if (!def) { others.push(item); continue; }
        if (!groups[def.key]) { groups[def.key] = { def: def, items: [] }; groupOrder.push(def.key); }
        groups[def.key].items.push(item);
    }
    var ordered = [];
    for (var g = 0; g < groupOrder.length; g++) {
        var grp = groups[groupOrder[g]], width = Math.max(2, String(grp.items.length).length);
        for (var idx = 0; idx < grp.items.length; idx++) {
            var entry = grp.items[idx], origFlags = extractFlags(entry.rawName);
            syncEntryName(entry, origFlags ? origFlags + grp.def.label + padNum(idx + 1, width) : grp.def.label + padNum(idx + 1, width));
            ordered.push(entry);
        }
    }
    return ordered.concat(others);
}

function rename(entries) {
    if (!entries.length) return "";
    var toRegex = function (pattern, flags) {
        if (!pattern) return null;
        try { return new RegExp(pattern, flags || ""); } catch (_) { return null; }
    };
    var keepRe = toRegex(keep), dropRe = toRegex(drop), wipeRe = toRegex(wipe, "g"), rules = [];
    if (name) {
        var arr = name.split("+");
        for (var i = 0; i < arr.length; i++) {
            var sep = arr[i].indexOf(":");
            if (sep > -1) {
                var src = arr[i].slice(0, sep).trim(), dst = arr[i].slice(sep + 1).trim();
                if (src) rules.push([src, dst]);
            }
        }
    }
    function editTitle(rawTitle) {
        var t = String(rawTitle || "").trim();
        if (!t) return "";
        if (keepRe && !keepRe.test(t)) return null;
        if (dropRe && dropRe.test(t)) return null;
        if (wipeRe) t = t.replace(wipeRe, "");
        for (var i = 0; i < rules.length; i++) if (t && rules[i][0]) t = t.split(rules[i][0]).join(rules[i][1]);
        if (flag) t = t.replace(FLAG_SEQ_RE, "");
        return t.replace(/\s{2,}/g, " ").trim();
    }
    function entryHashIndex(line) { var idx = line.lastIndexOf("#"); return idx > -1 ? idx + 1 : line.length; }

    var total = entries.length, results = [], matchedKeep = 0, matchedDrop = 0;
    for (var j = 0; j < total; j++) {
        var item = entries[j], rawN = String(item.rawName || "").trim();
        if (keepRe && rawN && keepRe.test(rawN)) matchedKeep++;
        if (dropRe && rawN && dropRe.test(rawN)) matchedDrop++;
        if (item.kind === "plain") {
            var nextPlain = editTitle(item.rawName);
            if (nextPlain === null || nextPlain === "") continue;
            results.push({ title: nextPlain, line: item.body ? nextPlain + " = " + item.body : nextPlain });
        } else if (item.kind === "share") {
            if (!item.rawName) {
                if (!keepRe) results.push({ title: "", line: item.line });
                continue;
            }
            var nextShare = editTitle(item.rawName);
            if (nextShare === null || nextShare === "") continue;
            var enc = encodeURIComponent(nextShare);
            results.push({ title: nextShare, line: item.hasHash ? item.line.slice(0, entryHashIndex(item.line)) + enc : item.line + "#" + enc });
        }
    }

    if (rank && results.length > 1) {
        var rankKeys = rank.split(">").map(function (k) { return k.trim(); }).filter(function (k) { return k.length > 0; });
        if (rankKeys.length > 0) {
            function getRankOrder(title) {
                for (var r = 0; r < rankKeys.length; r++) if (title.indexOf(rankKeys[r]) > -1) return r;
                return rankKeys.length;
            }
            var ranked = results.map(function (entry, idx) { return { entry: entry, idx: idx, r: getRankOrder(entry.title) }; });
            ranked.sort(function (a, b) { return a.r !== b.r ? a.r - b.r : a.idx - b.idx; });
            results = ranked.map(function (wrap) { return wrap.entry; });
        }
    }

    if (sort && results.length > 1) {
        var orderKeys = sort.split(">").map(function (k) { return k.trim(); }).filter(function (k) { return k.length > 0; });
        if (orderKeys.length > 0) {
            function getRank(title) {
                for (var r = 0; r < orderKeys.length; r++) if (title.indexOf(orderKeys[r]) > -1) return r;
                return orderKeys.length;
            }
            var indexed = results.map(function (entry, idx) { return { entry: entry, idx: idx, rank: getRank(entry.title) }; });
            indexed.sort(function (a, b) { return a.rank !== b.rank ? a.rank - b.rank : a.idx - b.idx; });
            results = indexed.map(function (wrap) { return wrap.entry; });
        }
    }

    if (note && (keep || drop)) {
        var kept = results.length, excluded = Math.max(0, total - kept);
        $notification.post("解析器", "", "保留 " + kept + "个节点 ➟ 排除 " + excluded + "个节点");
    }

    return results.map(function (entry) { return entry.line; }).join("\n");
}

(function main() {
    param();
    request(function (contentText, fetchedByUa) {
        var dec = base64(contentText);
        if (mode !== 1) { $done(dec); return; }
        var list = fetchedByUa ? parseShareLines(dec) : parsePlainLines(dec);
        if (note && fetchedByUa) $notification.post("解析器", "", "已启用替换UA请求拉取订阅共计 " + list.length + " 个节点");
        list = sanitizeEntries(list);
        list = tidyEntries(list);
        $done(rename(list));
    });
})();
