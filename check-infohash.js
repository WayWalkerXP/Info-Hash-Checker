(() => {
  const InfohashAbs = globalThis.InfohashAbs;
  const SITE_NAME = "torrent_site";

  function urlMatchesConfiguredBookUrl(currentUrl, bookUrl) {
    if (!bookUrl) return false;
    return currentUrl.startsWith(bookUrl);
  }

  function createMagnetLink(infoHash) {
    return `magnet:?xt=urn:btih:${infoHash}`;
  }

  function linkInfoHashCell(cell, infoHash) {
    if (cell.querySelector(`a[href="${createMagnetLink(infoHash)}"]`)) {
      return;
    }

    const link = document.createElement("a");
    link.href = createMagnetLink(infoHash);
    link.textContent = infoHash;

    cell.textContent = "";
    cell.appendChild(link);
  }

  function findBookIdentity() {
    const heading = document.querySelector(".postTitle h1");
    if (!heading) return null;

    const authors = [];
    for (const node of document.querySelectorAll("span.author")) {
      const name = node.textContent.replace(/\s+/g, " ").trim();
      if (name && !authors.includes(name)) authors.push(name);
    }

    const rawTitle = heading.textContent.replace(/\s+/g, " ").trim();
    const title = InfohashAbs.stripTrailingAuthors(rawTitle, authors);
    if (!title) return null;

    return { title, authors };
  }

  function isSafeHttpUrl(url) {
    return typeof url === "string" && /^https?:\/\//i.test(url);
  }

  function renderResultsTable(container, matches) {
    container.textContent = "";

    const summary = document.createElement("div");
    summary.className = "abs-summary";
    summary.textContent = matches.length === 1
      ? "1 hit found in Audiobookshelf"
      : `${matches.length} hits found in Audiobookshelf`;
    container.appendChild(summary);

    const tableWrap = document.createElement("div");
    tableWrap.className = "abs-table-wrap";

    const table = document.createElement("table");
    table.className = "abs-table";

    const thead = document.createElement("thead");
    const headerRow = document.createElement("tr");
    const headers = [
      "Title",
      "Author",
      "Narrator",
      "Series",
      "Series Part",
      "Length",
      "Bitrate",
      "Channels"
    ];

    for (const label of headers) {
      const th = document.createElement("th");
      th.textContent = label;
      headerRow.appendChild(th);
    }

    thead.appendChild(headerRow);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");

    for (const match of matches) {
      const tr = document.createElement("tr");

      const titleCell = document.createElement("td");
      titleCell.className = "abs-title-cell";
      if (isSafeHttpUrl(match.itemUrl)) {
        const link = document.createElement("a");
        link.href = match.itemUrl;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = match.title || "Untitled";
        titleCell.appendChild(link);
      } else {
        titleCell.textContent = match.title || "Untitled";
      }
      tr.appendChild(titleCell);

      const cells = [
        { value: match.author, nowrap: false },
        { value: match.narrator, nowrap: false },
        { value: match.series, nowrap: false },
        { value: match.seriesPart, nowrap: true },
        { value: match.length, nowrap: true },
        { value: match.bitrate, nowrap: true },
        { value: match.channels, nowrap: true }
      ];

      for (const cellData of cells) {
        const td = document.createElement("td");
        if (cellData.nowrap) {
          td.className = "abs-nowrap";
        }
        td.textContent = cellData.value || "—";
        tr.appendChild(td);
      }

      tbody.appendChild(tr);
    }

    table.appendChild(tbody);
    tableWrap.appendChild(table);
    container.appendChild(tableWrap);
  }

  function createAbsSearchDialog(identity) {
    const host = document.createElement("div");
    host.id = "infohash-tracker-abs-dialog-host";
    const shadow = host.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = `
      :host {
        all: initial;
      }

      .abs-backdrop {
        position: fixed;
        inset: 0;
        background: rgba(0, 0, 0, 0.72);
        z-index: 2147483647;
        display: none;
        align-items: center;
        justify-content: center;
        padding: 16px;
        box-sizing: border-box;
        font-family: Arial, sans-serif;
        font-size: 13px;
        color: #fff;
      }

      .abs-backdrop.open {
        display: flex;
      }

      .abs-dialog {
        background: #222;
        color: #fff;
        border: 2px solid gold;
        border-radius: 10px;
        width: min(1060px, 95vw);
        max-height: 88vh;
        display: flex;
        flex-direction: column;
        box-shadow: 0 8px 32px rgba(0, 0, 0, 0.75);
        overflow: hidden;
        box-sizing: border-box;
      }

      .abs-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 12px 16px;
        background: #181818;
        border-bottom: 1px solid #444;
      }

      .abs-header-title {
        margin: 0;
        font-size: 16px;
        font-weight: bold;
        color: gold;
      }

      .abs-close-x {
        background: transparent;
        color: #ccc;
        border: 1px solid #555;
        border-radius: 4px;
        font-size: 18px;
        line-height: 1;
        width: 28px;
        height: 28px;
        cursor: pointer;
        padding: 0;
      }

      .abs-close-x:hover {
        color: #fff;
        border-color: gold;
      }

      .abs-form {
        padding: 14px 16px;
        border-bottom: 1px solid #3a3a3a;
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 12px;
      }

      @media (max-width: 720px) {
        .abs-form {
          grid-template-columns: 1fr;
        }
      }

      .abs-field {
        display: flex;
        flex-direction: column;
        gap: 4px;
      }

      .abs-field label {
        font-weight: bold;
        color: #f0f0f0;
        font-size: 12px;
      }

      .abs-field input {
        width: 100%;
        box-sizing: border-box;
        padding: 7px 9px;
        background: #141414;
        color: #fff;
        border: 1px solid #666;
        border-radius: 5px;
        font-family: Arial, sans-serif;
        font-size: 13px;
      }

      .abs-field input:focus {
        outline: none;
        border-color: gold;
        box-shadow: 0 0 0 1px gold;
      }

      .abs-actions {
        grid-column: 1 / -1;
        display: flex;
        gap: 8px;
        align-items: center;
        flex-wrap: wrap;
        margin-top: 2px;
      }

      .abs-btn {
        border-radius: 6px;
        padding: 7px 14px;
        font-family: Arial, sans-serif;
        font-size: 13px;
        font-weight: bold;
        cursor: pointer;
      }

      .abs-btn-primary {
        background: gold;
        color: #000;
        border: 2px solid #000;
      }

      .abs-btn-primary:hover:not(:disabled) {
        background: #ffdf33;
      }

      .abs-btn-primary:disabled {
        opacity: 0.7;
        cursor: wait;
      }

      .abs-btn-secondary {
        background: #333;
        color: #fff;
        border: 1px solid #666;
      }

      .abs-btn-secondary:hover {
        background: #444;
        border-color: gold;
      }

      .abs-results {
        padding: 14px 16px;
        overflow: auto;
        flex: 1;
        min-height: 0;
      }

      .abs-status {
        color: #ddd;
        line-height: 1.4;
      }

      .abs-status.error {
        color: #ff8a80;
        background: rgba(176, 0, 32, 0.18);
        border: 1px solid #ff8a80;
        border-radius: 6px;
        padding: 10px 12px;
      }

      .abs-summary {
        font-weight: bold;
        color: gold;
        margin-bottom: 10px;
      }

      .abs-table-wrap {
        width: 100%;
        overflow: auto;
        border: 1px solid #444;
        border-radius: 6px;
      }

      .abs-table {
        width: 100%;
        border-collapse: collapse;
        font-size: 13px;
        line-height: 1.35;
      }

      .abs-table thead th {
        position: sticky;
        top: 0;
        background: #161616;
        color: gold;
        text-align: left;
        padding: 8px 10px;
        border-bottom: 2px solid #555;
        white-space: nowrap;
      }

      .abs-table tbody td {
        padding: 8px 10px;
        border-bottom: 1px solid #353535;
        vertical-align: top;
        color: #f3f3f3;
      }

      .abs-table tbody tr:nth-child(even) {
        background: #292929;
      }

      .abs-table tbody tr:hover {
        background: #333;
      }

      .abs-title-cell a {
        color: gold;
        text-decoration: underline;
        font-weight: bold;
      }

      .abs-title-cell a:hover {
        color: #fff176;
      }

      .abs-nowrap {
        white-space: nowrap;
      }
    `;

    const backdrop = document.createElement("div");
    backdrop.className = "abs-backdrop";
    backdrop.setAttribute("role", "dialog");
    backdrop.setAttribute("aria-modal", "true");
    backdrop.setAttribute("aria-label", "Search Audiobookshelf");

    const dialog = document.createElement("div");
    dialog.className = "abs-dialog";

    const header = document.createElement("div");
    header.className = "abs-header";

    const headerTitle = document.createElement("h2");
    headerTitle.className = "abs-header-title";
    headerTitle.textContent = "Search Audiobookshelf";

    const closeXButton = document.createElement("button");
    closeXButton.type = "button";
    closeXButton.className = "abs-close-x";
    closeXButton.setAttribute("aria-label", "Close");
    closeXButton.textContent = "×";

    header.appendChild(headerTitle);
    header.appendChild(closeXButton);

    const form = document.createElement("form");
    form.className = "abs-form";

    function createField(id, labelText, initialValue, placeholder) {
      const field = document.createElement("div");
      field.className = "abs-field";

      const label = document.createElement("label");
      label.setAttribute("for", id);
      label.textContent = labelText;

      const input = document.createElement("input");
      input.id = id;
      input.type = "text";
      input.value = initialValue;
      if (placeholder) input.placeholder = placeholder;
      input.autocomplete = "off";

      field.appendChild(label);
      field.appendChild(input);
      return { field, input };
    }

    const defaultTitle = identity.title || "";
    const defaultAuthor = Array.isArray(identity.authors) ? identity.authors.join(", ") : "";

    const titleField = createField("abs-title", "Title", defaultTitle, "Book title");
    const authorField = createField("abs-author", "Author", defaultAuthor, "Author name");
    const seriesField = createField("abs-series", "Series", "", "Optional series name");

    form.appendChild(titleField.field);
    form.appendChild(authorField.field);
    form.appendChild(seriesField.field);

    const actions = document.createElement("div");
    actions.className = "abs-actions";

    const searchButton = document.createElement("button");
    searchButton.type = "submit";
    searchButton.className = "abs-btn abs-btn-primary";
    searchButton.textContent = "Search";

    const resetButton = document.createElement("button");
    resetButton.type = "button";
    resetButton.className = "abs-btn abs-btn-secondary";
    resetButton.textContent = "Reset";

    const closeButton = document.createElement("button");
    closeButton.type = "button";
    closeButton.className = "abs-btn abs-btn-secondary";
    closeButton.textContent = "Close";

    actions.appendChild(searchButton);
    actions.appendChild(resetButton);
    actions.appendChild(closeButton);
    form.appendChild(actions);

    const results = document.createElement("div");
    results.className = "abs-results";

    function showStatusMessage(message, isError = false) {
      results.textContent = "";
      const box = document.createElement("div");
      box.className = isError ? "abs-status error" : "abs-status";
      box.textContent = message;
      results.appendChild(box);
    }

    showStatusMessage("Edit the Title, Author, or Series above and click Search.");

    dialog.appendChild(header);
    dialog.appendChild(form);
    dialog.appendChild(results);
    backdrop.appendChild(dialog);
    shadow.appendChild(style);
    shadow.appendChild(backdrop);

    let isOpen = false;
    let isSearching = false;
    let mousedownStartedOnBackdrop = false;

    function close() {
      isOpen = false;
      backdrop.classList.remove("open");
    }

    function open() {
      isOpen = true;
      backdrop.classList.add("open");
      titleField.input.focus();
    }

    function handleKeyEvent(event) {
      if (!isOpen) return;
      event.stopPropagation();
      if (event.type === "keydown" && event.key === "Escape") {
        event.preventDefault();
        close();
      }
    }

    backdrop.addEventListener("keydown", handleKeyEvent);
    backdrop.addEventListener("keyup", handleKeyEvent);
    backdrop.addEventListener("keypress", handleKeyEvent);

    document.addEventListener("keydown", (event) => {
      if (isOpen && event.key === "Escape") {
        event.preventDefault();
        close();
      }
    });

    backdrop.addEventListener("mousedown", (event) => {
      mousedownStartedOnBackdrop = event.target === backdrop;
    });

    backdrop.addEventListener("click", (event) => {
      if (mousedownStartedOnBackdrop && event.target === backdrop) {
        close();
      }
      mousedownStartedOnBackdrop = false;
    });

    closeXButton.addEventListener("click", close);
    closeButton.addEventListener("click", close);

    resetButton.addEventListener("click", () => {
      titleField.input.value = defaultTitle;
      authorField.input.value = defaultAuthor;
      seriesField.input.value = "";
      titleField.input.focus();
    });

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (isSearching) return;

      const title = titleField.input.value.trim();
      const author = authorField.input.value.trim();
      const series = seriesField.input.value.trim();

      if (!title && !author && !series) {
        showStatusMessage("Enter at least a title, author, or series to search.", true);
        return;
      }

      isSearching = true;
      searchButton.disabled = true;
      searchButton.textContent = "Searching...";
      showStatusMessage("Searching Audiobookshelf...");

      try {
        const response = await chrome.runtime.sendMessage({
          type: "abs-search",
          title,
          author,
          series
        });

        if (!response?.ok) {
          showStatusMessage(response?.error || "Lookup failed.", true);
          return;
        }

        if (!Array.isArray(response.matches) || response.matches.length === 0) {
          showStatusMessage("No matches found in Audiobookshelf.");
          return;
        }

        renderResultsTable(results, response.matches);
      } catch (error) {
        console.error("[InfoHash Tracker] Audiobookshelf search failed:", error);
        showStatusMessage("Lookup failed. Reload the extension and try again.", true);
      } finally {
        isSearching = false;
        searchButton.disabled = false;
        searchButton.textContent = "Search";
      }
    });

    document.body.appendChild(host);
    return { open, close };
  }

  function addLibraryCheckButton() {
    if (document.getElementById("infohash-tracker-abs-check")) return;

    const identity = findBookIdentity();
    const heading = document.querySelector(".postTitle h1");
    if (!identity || !heading) return;

    const wrap = document.createElement("div");
    wrap.id = "infohash-tracker-abs-check";
    wrap.style.margin = "12px 0";

    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Check Audiobookshelf";
    button.style.background = "gold";
    button.style.color = "black";
    button.style.border = "2px solid black";
    button.style.borderRadius = "6px";
    button.style.padding = "8px 12px";
    button.style.fontWeight = "bold";
    button.style.cursor = "pointer";

    let dialogController = null;

    button.addEventListener("click", () => {
      if (!dialogController) {
        dialogController = createAbsSearchDialog(identity);
      }
      dialogController.open();
    });

    wrap.appendChild(button);
    heading.insertAdjacentElement("afterend", wrap);
  }

  function findInfoHashOnPage() {
    const cells = Array.from(document.querySelectorAll("td"));

    for (let i = 0; i < cells.length - 1; i++) {
      const label = cells[i].textContent.trim().toLowerCase();

      if (label === "info hash:") {
        const possibleHash = cells[i + 1].textContent.trim().toLowerCase();

        if (/^[a-f0-9]{40}$/.test(possibleHash)) {
          linkInfoHashCell(cells[i + 1], possibleHash);
          return possibleHash;
        }
      }
    }

    return null;
  }

  function addDownloadedMarker(pageHash) {
    if (!document.getElementById("infohash-tracker-banner")) {
      const banner = document.createElement("div");
      banner.id = "infohash-tracker-banner";
      banner.textContent = `✓ Previously Downloaded: ${pageHash}`;

      banner.style.backgroundColor = "gold";
      banner.style.color = "black";
      banner.style.padding = "12px";
      banner.style.fontSize = "20px";
      banner.style.fontWeight = "bold";
      banner.style.textAlign = "center";
      banner.style.borderBottom = "2px solid black";

      document.body.insertBefore(banner, document.body.firstChild);
    }

    if (!document.getElementById("infohash-tracker-border")) {
      const border = document.createElement("div");
      border.id = "infohash-tracker-border";

      border.style.position = "fixed";
      border.style.top = "0";
      border.style.left = "0";
      border.style.width = "100vw";
      border.style.height = "100vh";
      border.style.border = "8px solid gold";
      border.style.boxSizing = "border-box";
      border.style.pointerEvents = "none";
      border.style.zIndex = "2147483647";
      border.style.boxShadow = "0 0 20px gold, 0 0 40px gold";

      document.body.appendChild(border);
    }
  }

  function formatDateTime(isoString) {
    if (!isoString) return "Never";

    const date = new Date(isoString);

    if (Number.isNaN(date.getTime())) {
      return "Unknown";
    }

    return date.toLocaleString();
  }

  async function addLastVisitPanel() {
    if (document.getElementById("infohash-tracker-last-visit")) return;

    const result = await chrome.storage.local.get({
      [`${SITE_NAME}_previous_session_started_at`]: null,
      [`${SITE_NAME}_current_session_started_at`]: null,
      [`${SITE_NAME}_last_magnet_click`]: null
    });

    const previousSession =
      result[`${SITE_NAME}_previous_session_started_at`];

    const currentSession =
      result[`${SITE_NAME}_current_session_started_at`];

    const lastMagnetClick =
      result[`${SITE_NAME}_last_magnet_click`];

    const panel = document.createElement("div");
    panel.id = "infohash-tracker-last-visit";

    panel.innerHTML = `
      <div style="font-weight:bold;margin-bottom:6px;color:gold;">
        InfoHash Tracker
      </div>
      <div>
        <strong>Last site visit:</strong><br>
        ${formatDateTime(previousSession)}
      </div>
      <div style="margin-top:8px;">
        <strong>Current session:</strong><br>
        ${formatDateTime(currentSession)}
      </div>
      <div style="margin-top:8px;">
        <strong>Last magnet click:</strong><br>
        ${formatDateTime(lastMagnetClick)}
      </div>
    `;

    panel.style.position = "fixed";
    panel.style.bottom = "20px";
    panel.style.right = "20px";
    panel.style.background = "#222";
    panel.style.color = "#fff";
    panel.style.padding = "10px 14px";
    panel.style.border = "2px solid gold";
    panel.style.borderRadius = "8px";
    panel.style.fontSize = "12px";
    panel.style.fontFamily = "Arial, sans-serif";
    panel.style.zIndex = "2147483647";
    panel.style.boxShadow = "0 0 10px rgba(0,0,0,0.5)";
    panel.style.maxWidth = "260px";
    panel.style.lineHeight = "1.35";

    document.body.appendChild(panel);
  }

  async function main() {
    const settings = await chrome.storage.local.get({
      bookUrl: "",
      showLastVisitBox: true,
      infoHashes: []
    });

    if (!urlMatchesConfiguredBookUrl(window.location.href, settings.bookUrl)) {
      return;
    }

    console.log("[InfoHash Tracker] check-infohash.js active");

    if (settings.showLastVisitBox) {
      await addLastVisitPanel();
    }

    addLibraryCheckButton();

    const pageHash = findInfoHashOnPage();

    if (!pageHash) {
      console.log("[InfoHash Tracker] No info hash found on this page.");
      return;
    }

    console.log("[InfoHash Tracker] Page hash found:", pageHash);

    const hashes = new Set(
      settings.infoHashes.map(h => h.toLowerCase())
    );

    if (hashes.has(pageHash)) {
      addDownloadedMarker(pageHash);
      console.log("[InfoHash Tracker] Previously downloaded:", pageHash);
    } else {
      console.log("[InfoHash Tracker] Not found in stored hashes:", pageHash);
    }
  }

  main();
})();
