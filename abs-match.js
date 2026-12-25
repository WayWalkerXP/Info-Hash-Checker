globalThis.InfohashAbs = (() => {
  const TITLE_STOP_WORDS = new Set([
    "a", "an", "the", "and", "or", "of", "in", "on", "with", "for", "to", "from", "by"
  ]);

  function normalizeServerUrl(value) {
    const trimmed = String(value || "").trim();
    if (!trimmed) return "";

    let url;
    try {
      url = new URL(trimmed);
    } catch (error) {
      return null;
    }

    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password) return null;

    url.hash = "";
    url.search = "";
    return url.toString().replace(/\/+$/, "");
  }

  function foldText(value) {
    return String(value || "")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/&/g, " and ")
      .replace(/['’]/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function normalizeTitle(value) {
    return foldText(value)
      .replace(/\b(the|a|an)\b/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function significantWords(normalizedTitle) {
    return normalizedTitle
      .split(" ")
      .filter(word => word.length > 1 && !TITLE_STOP_WORDS.has(word));
  }

  function titlesLikelyMatch(pageTitle, libraryTitle) {
    const page = normalizeTitle(pageTitle);
    const library = normalizeTitle(libraryTitle);
    if (!page || !library) return false;
    if (page === library) return true;

    const shorter = page.length <= library.length ? page : library;
    const longer = page.length <= library.length ? library : page;
    if (shorter.length >= 12 && longer.includes(shorter)) return true;

    const pageWords = significantWords(page);
    const libraryWords = significantWords(library);
    const [shorterWords, longerWords] = pageWords.length <= libraryWords.length
      ? [pageWords, libraryWords]
      : [libraryWords, pageWords];

    if (shorterWords.length < 3) return false;
    if (longerWords.length - shorterWords.length > 4) return false;

    const longerSet = new Set(longerWords);
    return shorterWords.every(word => longerSet.has(word));
  }

  const MAX_SEARCH_RESULTS = 100;
  const NATURAL_COLLATOR = new Intl.Collator(undefined, {
    numeric: true,
    sensitivity: "base"
  });

  function collapseInitials(folded) {
    return folded.replace(/\b([a-z])(?:\s+([a-z]))+\b/g, match => match.replace(/\s+/g, ""));
  }

  function parseAuthorsInput(authorInput) {
    let rawParts = [];

    if (Array.isArray(authorInput)) {
      rawParts = authorInput
        .filter(item => typeof item === "string")
        .map(item => item.trim());
    } else if (typeof authorInput === "string") {
      const trimmed = authorInput.trim();
      if (!trimmed) return [];

      if (trimmed.includes(";")) {
        rawParts = trimmed.split(";").map(part => part.trim());
      } else if (trimmed.includes(",")) {
        const commaParts = trimmed.split(",").map(part => part.trim()).filter(Boolean);
        if (
          commaParts.length === 2 &&
          !/\s/.test(commaParts[0]) &&
          !/\s/.test(commaParts[1])
        ) {
          rawParts = [`${commaParts[1]} ${commaParts[0]}`];
        } else {
          rawParts = commaParts;
        }
      } else {
        rawParts = [trimmed];
      }
    }

    const seen = new Set();
    const authors = [];
    for (const part of rawParts) {
      if (!part) continue;
      const key = part.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      authors.push(part);
    }

    return authors;
  }

  function authorsLikelyMatch(pageAuthors, libraryAuthorName) {
    const library = foldText(libraryAuthorName);
    if (!library || !Array.isArray(pageAuthors)) return false;

    const libraryCollapsed = collapseInitials(library);
    const libraryWords = library.split(" ").filter(Boolean);

    return pageAuthors.some(author => {
      const name = foldText(author);
      if (!name) return false;
      if (library === name || library.includes(name) || name.includes(library)) {
        return true;
      }

      const nameCollapsed = collapseInitials(name);
      if (
        libraryCollapsed === nameCollapsed ||
        libraryCollapsed.includes(nameCollapsed) ||
        nameCollapsed.includes(libraryCollapsed)
      ) {
        return true;
      }

      const parts = name.split(" ").filter(part => part.length > 1);
      if (parts.length >= 2) {
        const first = parts[0];
        const last = parts[parts.length - 1];
        if (last.length > 2 && library.includes(last) && library.includes(first)) {
          return true;
        }
      }

      const allParts = name.split(" ").filter(Boolean);
      if (allParts.length >= 2) {
        const first = allParts[0];
        const last = allParts[allParts.length - 1];
        if (
          first.length === 1 &&
          last.length > 2 &&
          libraryWords.includes(last) &&
          libraryWords.some(word => word !== last && word.startsWith(first))
        ) {
          return true;
        }
      }

      if (libraryWords.length >= 2) {
        const libFirst = libraryWords[0];
        const libLast = libraryWords[libraryWords.length - 1];
        if (
          libFirst.length === 1 &&
          libLast.length > 2 &&
          allParts.includes(libLast) &&
          allParts.some(word => word !== libLast && word.startsWith(libFirst))
        ) {
          return true;
        }
      }

      return false;
    });
  }

  function titleMatchesQuery(queryTitle, libraryTitle, librarySubtitle = "") {
    const rawQuery = String(queryTitle || "").trim();
    if (!rawQuery) return true;

    const libTitle = String(libraryTitle || "").trim();
    if (!libTitle) return false;

    const libSubtitle = String(librarySubtitle || "").trim();
    const combinedLib = libSubtitle ? `${libTitle} ${libSubtitle}` : libTitle;

    if (titlesLikelyMatch(rawQuery, libTitle)) return true;
    if (libSubtitle && titlesLikelyMatch(rawQuery, combinedLib)) return true;

    const qNorm = normalizeTitle(rawQuery) || foldText(rawQuery);
    const libTitleNorm = normalizeTitle(libTitle) || foldText(libTitle);

    const segments = rawQuery.split(/\s+(?:[-–—]|:)\s+/);
    for (const segment of segments) {
      const segNorm = normalizeTitle(segment);
      if (segNorm.length >= 4 && segNorm === libTitleNorm) {
        return true;
      }
    }

    if (
      libTitleNorm.length >= 8 &&
      significantWords(libTitleNorm).length >= 2 &&
      ` ${qNorm} `.includes(` ${libTitleNorm} `)
    ) {
      return true;
    }

    const fullLibNorm = normalizeTitle(combinedLib) || foldText(combinedLib);
    if (qNorm && fullLibNorm) {
      const qWords = qNorm.split(" ").filter(Boolean);
      const libWordSet = new Set(fullLibNorm.split(" ").filter(Boolean));
      if (qWords.length > 0 && qWords.every(word => libWordSet.has(word))) {
        return true;
      }
    }

    return false;
  }

  function seriesLikelyMatch(querySeries, librarySeriesName) {
    const rawQuery = String(querySeries || "").trim();
    if (!rawQuery) return true;

    const qNorm = normalizeTitle(rawQuery) || foldText(rawQuery);
    const sNorm = normalizeTitle(librarySeriesName) || foldText(librarySeriesName);
    if (!qNorm || !sNorm) return false;
    if (qNorm === sNorm) return true;

    const qWords = qNorm.split(" ").filter(Boolean);
    const sWordSet = new Set(sNorm.split(" ").filter(Boolean));
    if (qWords.length > 0 && qWords.every(word => sWordSet.has(word))) {
      return true;
    }

    if (qNorm.length >= 4 && sNorm.includes(qNorm)) {
      return true;
    }

    if (sNorm.length >= 6 && ` ${qNorm} `.includes(` ${sNorm} `)) {
      return true;
    }

    return false;
  }

  function formatDuration(seconds) {
    if (!Number.isFinite(seconds) || seconds <= 0) return "";
    if (seconds < 60) return `${Math.round(seconds)}s`;

    const totalMinutes = Math.round(seconds / 60);
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;

    return hours === 0 ? `${minutes}m` : `${hours}h ${minutes}m`;
  }

  function extractBitrate(audioFiles) {
    const valid = audioFiles.filter(file => Number(file?.bitRate) > 0);
    if (!valid.length) return "";

    let weightedBits = 0;
    let totalDuration = 0;
    for (const file of valid) {
      const duration = Number(file.duration);
      if (Number.isFinite(duration) && duration > 0) {
        weightedBits += Number(file.bitRate) * duration;
        totalDuration += duration;
      }
    }

    const avgBps = totalDuration > 0
      ? weightedBits / totalDuration
      : valid.reduce((sum, file) => sum + Number(file.bitRate), 0) / valid.length;

    const kbps = Math.round(avgBps / 1000);
    return kbps > 0 ? `${kbps} kbps` : "";
  }

  function formatSingleChannel(channels, layout) {
    const ch = Number(channels) || 0;
    const lay = String(layout || "").trim().toLowerCase();

    if (ch === 1) return "1 (Mono)";
    if (ch === 2) return "2 (Stereo)";
    if (ch > 0 && lay) return `${ch} (${lay})`;
    if (ch > 0) return String(ch);
    if (lay) return lay;
    return "";
  }

  function extractChannels(audioFiles) {
    const weights = new Map();

    for (const file of audioFiles) {
      const label = formatSingleChannel(file?.channels, file?.channelLayout);
      if (!label) continue;

      const duration = Number(file?.duration);
      const weight = Number.isFinite(duration) && duration > 0 ? duration : 1;
      weights.set(label, (weights.get(label) || 0) + weight);
    }

    let bestLabel = "";
    let bestWeight = -1;
    for (const [label, weight] of weights.entries()) {
      if (weight > bestWeight) {
        bestWeight = weight;
        bestLabel = label;
      }
    }

    return bestLabel;
  }

  function parseSeriesNameFallback(seriesName) {
    if (typeof seriesName !== "string" || !seriesName.trim()) return [];

    return seriesName
      .split(",")
      .map(chunk => chunk.trim())
      .filter(Boolean)
      .map(chunk => {
        const match = chunk.match(/^(.+?)\s+#(\S+)$/);
        if (match) {
          return {
            name: match[1].trim(),
            sequence: match[2].trim()
          };
        }
        return { name: chunk, sequence: "" };
      })
      .filter(entry => Boolean(entry.name));
  }

  function isExpandedBookItem(item) {
    return Boolean(
      item?.id &&
      Array.isArray(item?.media?.audioFiles) &&
      Array.isArray(item?.media?.metadata?.series)
    );
  }

  function extractBookDetails(item, querySeries = "") {
    const media = item?.media || {};
    const metadata = media.metadata || {};
    const title = String(metadata.title || "").trim();
    if (!item?.id || !title) return null;

    const subtitle = String(metadata.subtitle || "").trim();

    const author = String(metadata.authorName || "").trim() ||
      (Array.isArray(metadata.authors)
        ? metadata.authors.map(a => String(a?.name || "").trim()).filter(Boolean).join(", ")
        : "");

    const narrator = String(metadata.narratorName || "").trim() ||
      (Array.isArray(metadata.narrators)
        ? metadata.narrators.map(n => String(n || "").trim()).filter(Boolean).join(", ")
        : "");

    let seriesEntries = [];
    if (Array.isArray(metadata.series) && metadata.series.length > 0) {
      seriesEntries = metadata.series
        .map(entry => ({
          name: String(entry?.name || "").trim(),
          sequence: entry?.sequence != null ? String(entry.sequence).trim() : ""
        }))
        .filter(entry => Boolean(entry.name));
    } else if (typeof metadata.seriesName === "string" && metadata.seriesName.trim()) {
      seriesEntries = parseSeriesNameFallback(metadata.seriesName);
    }

    const trimmedQuerySeries = String(querySeries || "").trim();
    if (trimmedQuerySeries && seriesEntries.length > 1) {
      const matching = [];
      const others = [];
      for (const entry of seriesEntries) {
        if (seriesLikelyMatch(trimmedQuerySeries, entry.name)) {
          matching.push(entry);
        } else {
          others.push(entry);
        }
      }
      seriesEntries = [...matching, ...others];
    }

    const series = seriesEntries.map(entry => entry.name).join("; ");
    const hasAnySequence = seriesEntries.some(entry => Boolean(entry.sequence));
    let seriesPart = "";
    if (hasAnySequence) {
      seriesPart = seriesEntries.length === 1
        ? seriesEntries[0].sequence
        : seriesEntries.map(entry => entry.sequence || "—").join("; ");
    }

    const audioFiles = Array.isArray(media.audioFiles)
      ? media.audioFiles.filter(file => file && !file.exclude)
      : [];

    const durationSeconds = Number(media.duration) > 0
      ? Number(media.duration)
      : audioFiles.reduce((sum, file) => {
        const dur = Number(file?.duration);
        return sum + (Number.isFinite(dur) && dur > 0 ? dur : 0);
      }, 0);

    return {
      id: item.id,
      title,
      subtitle,
      author,
      narrator,
      seriesEntries,
      series,
      seriesPart,
      primarySeries: seriesEntries[0]?.name || "",
      primarySequence: seriesEntries[0]?.sequence || "",
      length: formatDuration(durationSeconds),
      bitrate: extractBitrate(audioFiles),
      channels: extractChannels(audioFiles)
    };
  }

  function compareSequence(leftSeq, rightSeq) {
    const leftHas = Boolean(leftSeq);
    const rightHas = Boolean(rightSeq);
    if (leftHas !== rightHas) return leftHas ? -1 : 1;
    if (!leftHas && !rightHas) return 0;

    const leftNum = Number(leftSeq);
    const rightNum = Number(rightSeq);
    if (Number.isFinite(leftNum) && Number.isFinite(rightNum) && leftNum !== rightNum) {
      return leftNum - rightNum;
    }

    return NATURAL_COLLATOR.compare(leftSeq, rightSeq);
  }

  function compareSeriesAndTitle(left, right) {
    const leftHasSeries = Boolean(left.primarySeries);
    const rightHasSeries = Boolean(right.primarySeries);

    if (leftHasSeries !== rightHasSeries) {
      return leftHasSeries ? -1 : 1;
    }

    if (leftHasSeries && rightHasSeries) {
      const seriesCmp = NATURAL_COLLATOR.compare(left.primarySeries, right.primarySeries);
      if (seriesCmp !== 0) return seriesCmp;

      const seqCmp = compareSequence(left.primarySequence, right.primarySequence);
      if (seqCmp !== 0) return seqCmp;
    }

    return NATURAL_COLLATOR.compare(left.title, right.title);
  }

  function selectSearchMatches(criteria, items) {
    const titleQuery = String(criteria?.title || "").trim();
    const seriesQuery = String(criteria?.series || "").trim();
    const authorList = parseAuthorsInput(
      criteria?.author !== undefined ? criteria.author : criteria?.authors
    );

    const deduped = new Map();
    for (const item of Array.isArray(items) ? items : []) {
      if (!item?.id) continue;
      const existing = deduped.get(item.id);
      if (!existing || (!isExpandedBookItem(existing) && isExpandedBookItem(item))) {
        deduped.set(item.id, item);
      }
    }

    const matches = [];
    for (const item of deduped.values()) {
      const details = extractBookDetails(item, seriesQuery);
      if (!details) continue;

      if (titleQuery && !titleMatchesQuery(titleQuery, details.title, details.subtitle)) {
        continue;
      }

      if (authorList.length) {
        const candidateAuthors = [
          details.author,
          ...((item?.media?.metadata?.authors || [])
            .map(a => String(a?.name || "").trim())
            .filter(Boolean))
        ].filter(Boolean);

        if (!candidateAuthors.some(name => authorsLikelyMatch(authorList, name))) {
          continue;
        }
      }

      if (seriesQuery) {
        if (!details.seriesEntries.some(entry => seriesLikelyMatch(seriesQuery, entry.name))) {
          continue;
        }
      }

      matches.push(details);
    }

    const normalizedTitleQuery = titleQuery ? normalizeTitle(titleQuery) : "";
    const normalizedSeriesQuery = seriesQuery ? normalizeTitle(seriesQuery) : "";

    matches.sort((left, right) => {
      if (normalizedTitleQuery) {
        const leftExact = normalizeTitle(left.title) === normalizedTitleQuery;
        const rightExact = normalizeTitle(right.title) === normalizedTitleQuery;
        if (leftExact !== rightExact) return leftExact ? -1 : 1;
        return compareSeriesAndTitle(left, right);
      }

      if (normalizedSeriesQuery) {
        const leftExact = normalizeTitle(left.primarySeries) === normalizedSeriesQuery;
        const rightExact = normalizeTitle(right.primarySeries) === normalizedSeriesQuery;
        if (leftExact !== rightExact) return leftExact ? -1 : 1;
        return compareSeriesAndTitle(left, right);
      }

      return compareSeriesAndTitle(left, right);
    });

    return matches.slice(0, MAX_SEARCH_RESULTS).map(match => ({
      id: match.id,
      title: match.title,
      author: match.author,
      narrator: match.narrator,
      series: match.series,
      seriesPart: match.seriesPart,
      length: match.length,
      bitrate: match.bitrate,
      channels: match.channels
    }));
  }

  function escapeRegExp(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function stripTrailingAuthors(title, authors) {
    const candidates = [];

    if (authors.length > 1) {
      candidates.push(authors.join(", "));
      candidates.push(authors.join(" & "));
    }

    if (authors.length) {
      candidates.push(authors[authors.length - 1]);
    }

    for (const candidate of candidates) {
      const pattern = new RegExp(`\\s+-\\s+${escapeRegExp(candidate)}\\s*$`, "i");
      const next = title.replace(pattern, "").trim();
      if (next && next !== title) return next;
    }

    return title;
  }

  function bookFromLibraryItem(item) {
    const title = item?.media?.metadata?.title || "";
    const authorName = item?.media?.metadata?.authorName || "";
    if (!item?.id || !title) return null;

    return {
      id: item.id,
      title,
      authorName
    };
  }

  function selectDuplicateMatches(pageTitle, pageAuthors, items) {
    const matches = [];
    const seen = new Set();

    for (const item of items) {
      const book = bookFromLibraryItem(item);
      if (!book || seen.has(book.id)) continue;
      if (!titlesLikelyMatch(pageTitle, book.title)) continue;

      seen.add(book.id);
      matches.push({
        ...book,
        authorMatches: authorsLikelyMatch(pageAuthors, book.authorName)
      });
    }

    matches.sort((left, right) => {
      if (left.authorMatches !== right.authorMatches) {
        return left.authorMatches ? -1 : 1;
      }
      return left.title.localeCompare(right.title);
    });

    return matches.slice(0, 8);
  }

  return {
    normalizeServerUrl,
    titlesLikelyMatch,
    authorsLikelyMatch,
    parseAuthorsInput,
    titleMatchesQuery,
    seriesLikelyMatch,
    formatDuration,
    extractBookDetails,
    selectSearchMatches,
    stripTrailingAuthors,
    selectDuplicateMatches
  };
})();

if (typeof module !== "undefined" && module.exports) {
  module.exports = globalThis.InfohashAbs;
}
