importScripts("abs-match.js");

const InfohashAbs = globalThis.InfohashAbs;

const ABS_SETTINGS_DEFAULTS = {
  absServerUrl: "",
  absApiKey: ""
};

const SEARCH_LIMIT = 25;
const AUTHOR_LOOKUP_LIMIT = 4;
const REQUEST_TIMEOUT_MS = 15000;
const EXPAND_BATCH_SIZE = 50;
const MAX_EXPAND_ITEMS = 100;

function absError(status) {
  if (status === 401 || status === 403) {
    return "Audiobookshelf rejected the API key.";
  }

  return `Audiobookshelf returned ${status}.`;
}

async function absFetch(serverUrl, apiKey, path, options = {}) {
  const { method = "GET", body } = options;
  const headers = {
    Accept: "application/json",
    Authorization: `Bearer ${apiKey}`
  };

  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  let response;

  try {
    response = await fetch(`${serverUrl}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
  } catch (error) {
    throw new Error("Could not reach the Audiobookshelf server.");
  }

  if (!response.ok) {
    throw new Error(absError(response.status));
  }

  return response.json();
}

async function readAbsSettings() {
  const stored = await chrome.storage.local.get(ABS_SETTINGS_DEFAULTS);
  const serverUrl = InfohashAbs.normalizeServerUrl(stored.absServerUrl);
  const apiKey = String(stored.absApiKey || "").trim();

  if (serverUrl === null) {
    return { ok: false, error: "The saved Audiobookshelf server URL is not valid." };
  }

  if (!serverUrl || !apiKey) {
    return { ok: false, error: "Save the Audiobookshelf server and API key in the extension popup." };
  }

  return { ok: true, serverUrl, apiKey };
}

async function bookLibraries(serverUrl, apiKey) {
  const payload = await absFetch(serverUrl, apiKey, "/api/libraries");
  const libraries = Array.isArray(payload?.libraries) ? payload.libraries : [];

  return libraries.filter(library => library && library.mediaType === "book" && library.id);
}

function isExpandedBookItem(item) {
  return Boolean(
    item?.id &&
    Array.isArray(item?.media?.audioFiles) &&
    Array.isArray(item?.media?.metadata?.series)
  );
}

async function expandLibraryItems(serverUrl, apiKey, itemIds) {
  const uniqueIds = Array.from(new Set(itemIds.filter(Boolean))).slice(0, MAX_EXPAND_ITEMS);
  const expandedById = new Map();

  for (let i = 0; i < uniqueIds.length; i += EXPAND_BATCH_SIZE) {
    const chunk = uniqueIds.slice(i, i + EXPAND_BATCH_SIZE);

    try {
      const payload = await absFetch(serverUrl, apiKey, "/api/items/batch/get", {
        method: "POST",
        body: { libraryItemIds: chunk }
      });

      for (const item of Array.isArray(payload?.libraryItems) ? payload.libraryItems : []) {
        if (item?.id) {
          expandedById.set(item.id, item);
        }
      }
    } catch (error) {
      for (let j = 0; j < chunk.length; j += 5) {
        const subChunk = chunk.slice(j, j + 5);
        const results = await Promise.allSettled(
          subChunk.map(id =>
            absFetch(serverUrl, apiKey, `/api/items/${encodeURIComponent(id)}?expanded=1`)
          )
        );

        for (const result of results) {
          if (result.status === "fulfilled" && result.value?.id) {
            expandedById.set(result.value.id, result.value);
          }
        }
      }
    }
  }

  return expandedById;
}

async function searchAbsBooks({ title, author, authors, series } = {}) {
  const settings = await readAbsSettings();
  if (!settings.ok) return settings;

  const titleQuery = String(title || "").trim().slice(0, 300);
  const seriesQuery = String(series || "").trim().slice(0, 300);
  const authorList = InfohashAbs.parseAuthorsInput(
    author !== undefined ? author : authors
  ).slice(0, AUTHOR_LOOKUP_LIMIT);

  if (!titleQuery && !seriesQuery && !authorList.length) {
    return { ok: false, error: "Enter a title, author, or series to search." };
  }

  const libraries = await bookLibraries(settings.serverUrl, settings.apiKey);
  if (!libraries.length) {
    return { ok: false, error: "No book library was found on that server." };
  }

  const searchCache = new Map();
  const seenAuthorIds = new Set();
  const candidates = new Map();

  async function searchLibrary(libraryId, query) {
    const trimmed = String(query || "").trim();
    if (!trimmed) return null;

    const cacheKey = `${libraryId}::${trimmed.toLowerCase()}`;
    if (searchCache.has(cacheKey)) {
      return searchCache.get(cacheKey);
    }

    const payload = await absFetch(
      settings.serverUrl,
      settings.apiKey,
      `/api/libraries/${encodeURIComponent(libraryId)}/search?q=${encodeURIComponent(trimmed)}&limit=${SEARCH_LIMIT}`
    );
    searchCache.set(cacheKey, payload);
    return payload;
  }

  function addCandidate(item, { fromMatchingSeries = false } = {}) {
    if (!item?.id) return;
    const existing = candidates.get(item.id);
    if (!existing) {
      candidates.set(item.id, { item, fromMatchingSeries });
      return;
    }

    if (!isExpandedBookItem(existing.item) && isExpandedBookItem(item)) {
      existing.item = item;
    }
    if (fromMatchingSeries) {
      existing.fromMatchingSeries = true;
    }
  }

  for (const library of libraries) {
    if (titleQuery) {
      const payload = await searchLibrary(library.id, titleQuery);
      for (const entry of payload?.book || []) {
        addCandidate(entry?.libraryItem);
      }
    }

    if (seriesQuery) {
      const payload = await searchLibrary(library.id, seriesQuery);
      for (const seriesEntry of payload?.series || []) {
        const seriesObj = seriesEntry?.series || seriesEntry;
        if (InfohashAbs.seriesLikelyMatch(seriesQuery, seriesObj?.name || "")) {
          for (const bookItem of Array.isArray(seriesEntry?.books) ? seriesEntry.books : []) {
            addCandidate(bookItem, { fromMatchingSeries: true });
          }
        }
      }
      for (const entry of payload?.book || []) {
        addCandidate(entry?.libraryItem);
      }
    }

    if (authorList.length) {
      for (const authorName of authorList) {
        const payload = await searchLibrary(library.id, authorName);
        for (const entry of payload?.book || []) {
          addCandidate(entry?.libraryItem);
        }

        const matchingAuthors = (payload?.authors || [])
          .filter(a => a?.id && InfohashAbs.authorsLikelyMatch([authorName], a.name))
          .slice(0, 3);

        for (const matchedAuthor of matchingAuthors) {
          if (seenAuthorIds.has(matchedAuthor.id)) continue;
          seenAuthorIds.add(matchedAuthor.id);

          const authorPayload = await absFetch(
            settings.serverUrl,
            settings.apiKey,
            `/api/authors/${encodeURIComponent(matchedAuthor.id)}?include=items`
          );

          for (const item of Array.isArray(authorPayload?.libraryItems) ? authorPayload.libraryItems : []) {
            addCandidate(item);
          }
        }
      }
    }
  }

  const prelimCandidates = [];
  for (const candidate of candidates.values()) {
    const item = candidate.item;
    const metadata = item?.media?.metadata || {};

    if (titleQuery && !InfohashAbs.titleMatchesQuery(titleQuery, metadata.title, metadata.subtitle)) {
      continue;
    }

    if (seriesQuery && !candidate.fromMatchingSeries) {
      const hasKnownSeriesInfo = isExpandedBookItem(item) || typeof metadata.seriesName === "string";
      if (hasKnownSeriesInfo) {
        const prelim = InfohashAbs.extractBookDetails(item, seriesQuery);
        if (!prelim || !prelim.seriesEntries.some(e => InfohashAbs.seriesLikelyMatch(seriesQuery, e.name))) {
          continue;
        }
      }
    }

    prelimCandidates.push(candidate);
  }

  const idsToExpand = prelimCandidates
    .filter(candidate => !isExpandedBookItem(candidate.item))
    .map(candidate => candidate.item.id);

  const expandedById = idsToExpand.length
    ? await expandLibraryItems(settings.serverUrl, settings.apiKey, idsToExpand)
    : new Map();

  const mergedItems = prelimCandidates.map(
    candidate => expandedById.get(candidate.item.id) || candidate.item
  );

  const matches = InfohashAbs.selectSearchMatches(
    { title: titleQuery, authors: authorList, series: seriesQuery },
    mergedItems
  ).map(match => ({
    ...match,
    itemUrl: `${settings.serverUrl}/item/${encodeURIComponent(match.id)}`
  }));

  return { ok: true, matches };
}

async function testConnection(serverUrlInput, apiKeyInput) {
  const serverUrl = InfohashAbs.normalizeServerUrl(serverUrlInput);
  const apiKey = String(apiKeyInput || "").trim();

  if (serverUrl === null) {
    return { ok: false, error: "Enter a valid http or https server URL." };
  }

  if (!serverUrl || !apiKey) {
    return { ok: false, error: "Enter a server URL and API key." };
  }

  const libraries = await bookLibraries(serverUrl, apiKey);
  if (!libraries.length) {
    return { ok: false, error: "Connected, but no book library was found." };
  }

  const names = libraries.map(library => library.name || library.id);
  return {
    ok: true,
    message: `Connected to ${names.length === 1 ? "book library" : "book libraries"}: ${names.join(", ")}.`
  };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message.type !== "string") return;

  if (message.type === "abs-search" || message.type === "abs-check") {
    searchAbsBooks(message)
      .then(sendResponse)
      .catch(error => {
        sendResponse({ ok: false, error: error.message || "Lookup failed." });
      });
    return true;
  }

  if (message.type === "abs-test") {
    testConnection(message.serverUrl, message.apiKey)
      .then(sendResponse)
      .catch(error => {
        sendResponse({ ok: false, error: error.message || "Connection test failed." });
      });
    return true;
  }
});
