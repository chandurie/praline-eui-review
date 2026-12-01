/*
 * Complete EUI sequence catalogue.
 *
 * The whole released inventory is embedded in the page, but only one page of
 * rows is ever in the DOM and the explorer draws its marks as a handful of
 * paths rather than one node per sequence. That is the difference between this
 * browser and the polar ones: they list hundreds of candidates, this one lists
 * thousands of sequences, so both the table and the plot are built to stay
 * responsive at that size.
 *
 * Nothing here reclassifies anything. Every physical value is the generated
 * one; the only computed quantities are screen positions.
 */
(function () {
  "use strict";

  var dataNode = document.querySelector('script[type="application/json"]');
  var payload = dataNode ? JSON.parse(dataNode.textContent) : {};
  var sequences = payload.sequences || [];
  /* HRI EUV short observations are a seventh track. Their rows ride in the
   * same list under their own product key, so every lane, chip and explorer
   * series treats them as it treats a product. Many are truncated by
   * recoding, so their Image filter opens on complete ones. */
  var SHORT_PRODUCT = "hrieuv-shorts";
  var SHORT_DEFAULT_FRAMES = "complete";
  var polarAvailable = Boolean(payload.polar && payload.polar.available);
  var products = payload.products || [];
  var productById = {};
  products.forEach(function (product) {
    productById[product.key] = product;
  });

  var servePort = payload.transport && payload.transport.servePort
    ? payload.transport.servePort
    : 8000;
  var servePath = payload.transport && payload.transport.servePath
    ? payload.transport.servePath
    : "eui_SequenceWeb/index.html";
  var browsers = payload.browsers || {};
  var contextDatasets = payload.jhelioviewer &&
    payload.jhelioviewer.contextDatasets
    ? payload.jhelioviewer.contextDatasets
    : [];

  var byId = {};
  var byLegacyId = {};
  sequences.forEach(function (item) {
    byId[item.id] = item;
    if (item.legacyId) {
      byLegacyId[item.legacyId] = item;
    }
  });

  var requestedPopulation = "all";
  try {
    requestedPopulation = new URLSearchParams(
      window.location.search
    ).get("population") || "all";
  } catch (ignore) {
    requestedPopulation = "all";
  }
  if (requestedPopulation !== "polar" || !polarAvailable) {
    requestedPopulation = "all";
  }

  var THEME_KEY = "praline-polar-theme";
  var SEARCH_DEBOUNCE_MS = 140;
  var PAGE_SIZE = Number(payload.pageSize) > 0 ? Number(payload.pageSize) : 50;

  var state = {
    search: "",
    population: requestedPopulation,
    products: {},
    year: "all",
    obsMode: "all",
    dataname: "all",
    pole: "all",
    frames: SHORT_DEFAULT_FRAMES,
    sort: "start-desc",
    view: "cards",
    page: 0,
    visible: sequences.slice(),
    activeId: null,
    /* The record the dialog is showing, and the sequence the dock is
       holding, are two different things: closing the dialog ends the first
       and must not end the second. */
    selectedId: null
  };
  products.forEach(function (product) {
    state.products[product.key] = true;
  });

  var el = {
    grid: document.getElementById("grid"),
    tableWrap: document.getElementById("table-wrap"),
    tableBody: document.getElementById("table-body"),
    empty: document.getElementById("empty"),
    count: document.getElementById("result-count"),
    search: document.getElementById("search"),
    polarPopulation: document.getElementById("population-polar"),
    frames: document.getElementById("frames"),
    framesField: document.getElementById("frames-field"),
    framesReveal: document.getElementById("frames-reveal"),
    productFilter: document.getElementById("product-filter"),
    explorerProducts: document.getElementById("explorer-products"),
    ribbonProducts: document.getElementById("ribbon-products"),
    year: document.getElementById("year"),
    pole: document.getElementById("pole"),
    obsMode: document.getElementById("obsmode"),
    dataname: document.getElementById("dataname"),
    sort: document.getElementById("sort"),
    reset: document.getElementById("reset"),
    pager: document.getElementById("pager"),
    pageFirst: document.getElementById("page-first"),
    pagePrev: document.getElementById("page-prev"),
    pageNext: document.getElementById("page-next"),
    pageLast: document.getElementById("page-last"),
    pageStatus: document.getElementById("page-status"),
    panels: document.getElementById("panels"),
    tooltip: document.getElementById("chart-tooltip"),
    ribbonHost: document.getElementById("ribbon-host"),
    ribbonTooltip: document.getElementById("ribbon-tooltip"),
    ribbonKey: document.getElementById("ribbon-key"),
    ribbonNote: document.getElementById("ribbon-note"),
    toast: document.getElementById("toast"),
    hub: document.getElementById("hub-status"),
    hubText: document.getElementById("hub-status-text"),
    helpToggle: document.getElementById("help-toggle"),
    helpPanel: document.getElementById("help-panel"),
    themeToggle: document.getElementById("theme-toggle"),
    themeToggleText: document.getElementById("theme-toggle-text"),
    statSpan: document.getElementById("stat-span"),
    provenanceSources: document.getElementById("provenance-sources"),
    downloads: document.getElementById("downloads"),
    dataEmpty: document.getElementById("data-empty"),
    figureGallery: document.getElementById("figure-gallery"),
    figureGalleryGrid: document.getElementById("figure-gallery-grid"),
    detail: document.getElementById("detail"),
    detailImage: document.getElementById("detail-image"),
    detailCaption: document.getElementById("detail-caption"),
    detailBrowser: document.getElementById("detail-browser"),
    detailPolarSection: document.getElementById("detail-polar-section"),
    detailPolar: document.getElementById("detail-polar"),
    detailPolarNote: document.getElementById("detail-polar-note"),
    detailPolarJhv: document.getElementById("detail-polar-jhv"),
    detailPairJhv: document.getElementById("detail-pair-jhv"),
    detailAlongside: document.getElementById("detail-alongside"),
    detailPairDownload: document.getElementById("detail-pair-download"),
    detailPolarDownload: document.getElementById("detail-polar-download"),
    detailContext: document.getElementById("detail-context"),
    detailReadings: document.querySelector(".detail__readings"),
    populationProvenance: document.getElementById("population-provenance"),
    transportNotice: document.getElementById("transport-notice"),
    serveCommand: document.getElementById("serve-command"),
    copyServeCommand: document.getElementById("copy-serve-command"),
    servedPageLink: document.getElementById("served-page-link"),
    cardTemplate: document.getElementById("card-template"),
    rowTemplate: document.getElementById("row-template"),
    dock: document.getElementById("dock"),
    dockProduct: document.getElementById("dock-product"),
    dockTitle: document.getElementById("dock-title"),
    dockMeta: document.getElementById("dock-meta"),
    dockStats: document.getElementById("dock-stats"),
    dockJhv: document.getElementById("dock-jhv"),
    dockPolarJhv: document.getElementById("dock-polar-jhv"),
    dockPairJhv: document.getElementById("dock-pair-jhv"),
    dockRecord: document.getElementById("dock-record"),
    dockBrowser: document.getElementById("dock-browser"),
    dockCopy: document.getElementById("dock-copy"),
    dockClear: document.getElementById("dock-clear")
  };

  /* ------------------------------------------------------------- format */

  function pad(value) {
    return value < 10 ? "0" + value : String(value);
  }

  function parseTime(iso) {
    if (!iso) {
      return null;
    }
    var stamp = Date.parse(iso.indexOf("Z") === -1 ? iso + "Z" : iso);
    return isNaN(stamp) ? null : stamp;
  }

  function timeOf(item) {
    if (typeof item.t0 === "number") {
      return item.t0;
    }
    return parseTime(item.start);
  }

  function formatDateTime(iso) {
    var stamp = parseTime(iso);
    if (stamp === null) {
      return iso || "";
    }
    var date = new Date(stamp);
    return (
      date.getUTCFullYear() +
      "-" + pad(date.getUTCMonth() + 1) +
      "-" + pad(date.getUTCDate()) +
      " " + pad(date.getUTCHours()) +
      ":" + pad(date.getUTCMinutes()) +
      ":" + pad(date.getUTCSeconds())
    );
  }

  /* The same rendering as `formatDateTime`, for a time that is already an
   * epoch rather than a table's ISO text. */
  function formatStamp(stamp) {
    if (stamp === null || stamp === undefined || isNaN(stamp)) {
      return "-";
    }
    return formatDateTime(new Date(stamp).toISOString());
  }

  function formatDuration(seconds) {
    if (seconds === null || seconds === undefined || isNaN(seconds)) {
      return "-";
    }
    /* A single-frame short observation lasts only its exposure, which whole
       seconds would round to nothing. */
    if (seconds < 1) {
      return formatNumber(seconds, 2) + " s";
    }
    var total = Math.round(seconds);
    if (total < 60) {
      return total + " s";
    }
    if (total < 3600) {
      return Math.floor(total / 60) + " min " + pad(total % 60) + " s";
    }
    /* Round to the minute before splitting off the hours, or 3 h 59.9 min
       reads as "3 h 60 min". */
    var minutes = Math.round(total / 60);
    return Math.floor(minutes / 60) + " h " + pad(minutes % 60) + " min";
  }

  function formatNumber(value, digits) {
    if (value === null || value === undefined || isNaN(value)) {
      return "-";
    }
    return Number(value).toFixed(digits === undefined ? 2 : digits);
  }

  function formatSignedNumber(value, digits) {
    if (value === null || value === undefined || isNaN(value)) {
      return "-";
    }
    var text = formatNumber(Math.abs(value), digits);
    return (value < 0 ? "−" : "+") + text;
  }

  function formatCount(value) {
    return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  }

  function sequenceYear(item) {
    var stamp = timeOf(item);
    return stamp === null ? null : new Date(stamp).getUTCFullYear();
  }

  function isShort(item) {
    return item.product === SHORT_PRODUCT;
  }

  /* One vocabulary for what a short observation's frames hold, the same
   * words in the filter, the card flag, the record, the tooltip and the
   * help panel's definitions. The class is the catalogue's, read from the
   * recoding headers of every frame. */
  var IMAGERY_LABELS = {
    complete: "Complete",
    sparse: "Sparse",
    empty: "Empty"
  };

  function imageryLabel(item) {
    return IMAGERY_LABELS[item.imagery] || "-";
  }

  /* What a reader cannot tell from the picture: that pixels below the
   * recoding floor were not sent, or that there is no picture at all. */
  function imageryNote(item) {
    if (!isShort(item)) {
      return "";
    }
    if (item.imagery === "empty") {
      return "Empty: no pixel rose above the recoding floor, so the files " +
        "hold no data.";
    }
    if (item.imagery === "sparse") {
      if (!item.finiteFraction) {
        return "Sparse: this first frame is empty; later frames keep " +
          "pixels above the recoding floor.";
      }
      /* A count, not a percentage: a sparse frame can carry a handful of
         pixels out of four million, which any rounded share reads as 0. */
      var total = (item.naxis1 || 0) * (item.naxis2 || 0);
      var sent = total
        ? " (" + formatCount(Math.round(item.finiteFraction * total)) +
          " of " + formatCount(total) + " pixels sent)"
        : "";
      return "Sparse: pixels below the recoding floor were not sent" + sent +
        "; the rest of the frame is empty.";
    }
    return "";
  }

  function mosaicText(item) {
    return item.mosaicPointings
      ? "Mosaic of " + formatCount(item.mosaicPointings) + " pointings"
      : "";
  }

  /* A short observation's spacing is often uneven by design - four frames
   * two seconds apart, then a pause for the normal image - so the typical
   * value comes with its range. */
  function cadenceText(item) {
    var text = formatNumber(item.cadenceS, 1) + " s";
    if (typeof item.cadenceMinS === "number" &&
        typeof item.cadenceMaxS === "number" &&
        item.cadenceMaxS > item.cadenceMinS) {
      text += " (irregular, " + formatNumber(item.cadenceMinS, 0) + "\u2013" +
        formatNumber(item.cadenceMaxS, 0) + " s)";
    }
    return text;
  }

  /* Links to other records by identifier. They go through the hash, so a
   * link across populations lands exactly as a deep link would. */
  function sequenceLinks(ids) {
    var span = document.createElement("span");
    ids.forEach(function (id, index) {
      if (index) {
        span.appendChild(document.createTextNode(", "));
      }
      var link = document.createElement("a");
      link.href = "#" + id;
      link.textContent = id;
      span.appendChild(link);
    });
    return span;
  }

  function productOf(item) {
    return productById[item.product] || {
      key: item.product,
      label: item.product,
      shape: "circle",
      scope: "normal",
      colour: { light: "#666666", dark: "#999999" }
    };
  }

  /* -------------------------------------------------------------- theme */

  var currentTheme = "dark";

  function productColour(product) {
    var colour = product && product.colour ? product.colour : null;
    if (!colour) {
      return "#888888";
    }
    return currentTheme === "light" ? colour.light : colour.dark;
  }

  /* The help panel's diagrams name products in colour, so they read from
   * the one encoding table rather than restating a hex, and are repainted
   * on a theme switch like every other mark. A diagram for a product this
   * build does not carry is simply left as authored. */
  function paintHelpDiagrams() {
    var nodes = document.querySelectorAll("[data-diagram-product]");
    Array.prototype.forEach.call(nodes, function (node) {
      var product = productById[node.getAttribute("data-diagram-product")];
      if (!product) {
        return;
      }
      node.setAttribute(
        node.hasAttribute("data-diagram-stroke") ? "stroke" : "fill",
        productColour(product)
      );
    });
  }

  function applyTheme(theme) {
    currentTheme = theme;
    document.documentElement.setAttribute("data-theme", theme);
    paintHelpDiagrams();
    var isDark = theme === "dark";
    el.themeToggle.setAttribute("aria-pressed", isDark ? "true" : "false");
    el.themeToggleText.textContent = isDark ? "Light mode" : "Dark mode";
    try {
      window.localStorage.setItem(THEME_KEY, theme);
    } catch (error) {
      /* storage is optional */
    }
  }

  function initTheme() {
    var stored = null;
    try {
      stored = window.localStorage.getItem(THEME_KEY);
    } catch (error) {
      stored = null;
    }
    if (stored !== "light" && stored !== "dark") {
      stored = window.matchMedia &&
        window.matchMedia("(prefers-color-scheme: light)").matches
        ? "light"
        : "dark";
    }
    applyTheme(stored);
  }

  /* -------------------------------------------------------------- toast */

  var toastTimer = null;

  function toast(message, tone) {
    el.toast.textContent = message;
    el.toast.setAttribute("data-tone", tone || "info");
    el.toast.setAttribute("data-visible", "true");
    if (toastTimer) {
      window.clearTimeout(toastTimer);
    }
    toastTimer = window.setTimeout(function () {
      el.toast.setAttribute("data-visible", "false");
    }, 5200);
  }

  function fallbackCopyText(text) {
    var field = document.createElement("textarea");
    field.value = text;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.opacity = "0";
    document.body.appendChild(field);
    field.select();
    var copied = false;
    try {
      copied = document.execCommand("copy");
    } catch (error) {
      copied = false;
    }
    document.body.removeChild(field);
    return copied;
  }

  function copyText(text, onCopied) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(onCopied).catch(function () {
        if (fallbackCopyText(text)) {
          onCopied();
        } else {
          toast(text, "warn");
        }
      });
      return;
    }
    if (fallbackCopyText(text)) {
      onCopied();
    } else {
      toast(text, "warn");
    }
  }

  function shellQuote(text) {
    return "'" + text.replace(/'/g, "'\"'\"'") + "'";
  }

  /*
   * Three transports, not two. The page used to ask only whether it was
   * served, which made a public host indistinguishable from a loopback one:
   * the same "run python -m http.server" recovery copy, and the same silent
   * fall-through when the SAMP hub could not be reached. A reader on the
   * published site can do nothing with a serve command, and needs to be told
   * why JHelioviewer did not answer.
   */
  var LOOPBACK_HOSTS = ["127.0.0.1", "localhost", "::1", "[::1]"];

  function detectTransport() {
    if (window.location.protocol === "file:") {
      return "file";
    }
    if (window.location.protocol !== "http:" &&
        window.location.protocol !== "https:") {
      return "file";
    }
    var host = window.location.hostname;
    if (LOOPBACK_HOSTS.indexOf(host) !== -1 ||
        /\.localhost$/.test(host)) {
      return "local";
    }
    return "public";
  }

  var transportMode = detectTransport();
  var isServed = transportMode !== "file";
  var isPublic = transportMode === "public";

  function initTransportNotice() {
    /*
     * The loopback recovery copy is meaningful only from the file system.
     * On the published site it is removed outright rather than hidden, so a
     * reader cannot reach it and no screenshot can suggest it is required.
     */
    /*
     * Drop whatever this origin can never act on, and reveal only the public
     * copy. The local-only nodes keep the visibility the template gave them:
     * the recovery panel stays hidden until the file:// branch below opens
     * it, so this must not unhide them wholesale.
     */
    document.querySelectorAll(
      "[data-transport='" + (isPublic ? "local" : "public") + "']"
    ).forEach(function (node) {
      node.remove();
    });
    if (isPublic) {
      document.querySelectorAll("[data-transport='public']")
        .forEach(function (node) {
          node.hidden = false;
        });
    }
    if (isServed || !el.transportNotice) {
      return;
    }
    var pathname = window.location.pathname;
    try {
      pathname = decodeURIComponent(pathname);
    } catch (error) {
      /* Keep the encoded path rather than hiding the recovery command. */
    }
    var separator = pathname.lastIndexOf("/");
    var pageDirectory = separator >= 0 ? pathname.slice(0, separator) : ".";
    var parentSeparator = pageDirectory.lastIndexOf("/");
    var directory = parentSeparator >= 0
      ? pageDirectory.slice(0, parentSeparator)
      : ".";
    el.serveCommand.textContent =
      "python -m http.server --bind 127.0.0.1 --directory " +
      shellQuote(directory) + " " + servePort;
    el.servedPageLink.href = "http://127.0.0.1:" + servePort + "/" + servePath;
    el.transportNotice.hidden = false;
  }

  function jhvActionLabel(compact) {
    if (isServed) {
      return compact ? "Open" : "Open in JHelioviewer";
    }
    return compact ? "Download" : "Download .jhv";
  }

  /* --------------------------------------------------------------- SAMP */

  var sampMeta = {
    "samp.name": "PRALINE EUI sequences",
    "samp.description": "Solar Orbiter EUI observing-sequence catalogue",
    "samp.documentation.url": window.location.href
  };
  var connector = null;
  var hubAvailable = false;
  var pendingStateLoads = {};
  var completionMtype = payload.jhelioviewer
    ? payload.jhelioviewer.stateCompletedMtype
    : "";
  var callableClient = null;
  var subscriptions = {};

  if (window.samp && isServed) {
    if (completionMtype && window.samp.CallableClient) {
      callableClient = new window.samp.CallableClient();
      callableClient.callHandler[completionMtype] = handleStateCompletion;
      subscriptions[completionMtype] = {};
    }
    connector = new window.samp.Connector(
      "PRALINE EUI sequences",
      sampMeta,
      callableClient,
      subscriptions
    );
  }

  /*
   * Probing used to be an unconditional 5 s interval for the life of the tab.
   * On the published site that is a request the browser may refuse — Safari
   * cannot do Web SAMP at all, and Chrome 142+ gates loopback behind a Local
   * Network Access grant — so an unbounded timer means a failed request and a
   * console error every 5 s for every visitor who is not running the viewer.
   * Probe briefly, slow down, then stop and let the reader ask again.
   */
  var HUB_POLL_FAST_MS = 5000;
  var HUB_POLL_SLOW_MS = 30000;
  var HUB_FAST_ATTEMPTS = 6;
  var HUB_MAX_ATTEMPTS = 10;
  var hubFailures = 0;
  var hubTimer = null;
  var hubGaveUp = false;

  function hubStateText(state) {
    if (state === "live") {
      return "JHelioviewer available";
    }
    if (!isServed) {
      return "Direct loading needs the served page";
    }
    if (state === "blocked") {
      return "JHelioviewer not detected · check again";
    }
    return "JHelioviewer not detected";
  }

  function hubStateTitle(state) {
    if (state === "live") {
      return "Connected to a SAMP hub; sequences load straight into " +
        "JHelioviewer.";
    }
    if (!isServed) {
      return "Open this page over HTTP to reach the SAMP hub.";
    }
    if (isPublic) {
      return "No SAMP hub answered. Either JHelioviewer is not running, or " +
        "this browser blocked the connection to it — Safari cannot do " +
        "Web SAMP, and Chrome asks once for local network access. States " +
        "can always be downloaded instead.";
    }
    return "No SAMP hub answered. Start JHelioviewer and check again.";
  }

  function applyHubState(state) {
    if (!el.hub) {
      return;
    }
    el.hub.setAttribute("data-state", state);
    el.hub.title = hubStateTitle(state);
    if (el.hubText) {
      el.hubText.textContent = hubStateText(state);
    }
    var recheckable = state === "blocked" || state === "offline";
    el.hub.setAttribute("role", recheckable && isServed ? "button" : "status");
    if (recheckable && isServed) {
      el.hub.setAttribute("tabindex", "0");
    } else {
      el.hub.removeAttribute("tabindex");
    }
  }

  function setHubState(available) {
    hubAvailable = Boolean(available);
    if (available) {
      hubFailures = 0;
      hubGaveUp = false;
      applyHubState("live");
      return;
    }
    hubFailures += 1;
    applyHubState(hubGaveUp ? "blocked" : "offline");
  }

  function stopHubPolling() {
    if (hubTimer !== null) {
      window.clearTimeout(hubTimer);
      hubTimer = null;
    }
  }

  function scheduleHubPoll() {
    stopHubPolling();
    if (!connector || !window.samp) {
      return;
    }
    if (!hubAvailable && hubFailures >= HUB_MAX_ATTEMPTS) {
      hubGaveUp = true;
      applyHubState("blocked");
      return;
    }
    var delay = hubAvailable || hubFailures < HUB_FAST_ATTEMPTS
      ? HUB_POLL_FAST_MS
      : HUB_POLL_SLOW_MS;
    hubTimer = window.setTimeout(pollHub, delay);
  }

  function pollHub() {
    if (!connector || !window.samp) {
      setHubState(false);
      return;
    }
    window.samp.ping(function (available) {
      setHubState(available);
      scheduleHubPoll();
    });
  }

  /* A reader who starts JHelioviewer after giving up needs a way back in. */
  function recheckHub() {
    if (!connector || !window.samp) {
      return;
    }
    hubFailures = 0;
    hubGaveUp = false;
    applyHubState("checking");
    pollHub();
  }

  function sampSend(mtype, params, onAccepted, onFailed) {
    var message = new window.samp.Message(mtype, params);
    var failed = function (error) {
      setHubState(false);
      onFailed(error);
    };
    var send = function (connection) {
      setHubState(true);
      connection.notifyAll(
        [message],
        function (recipients) {
          if (!recipients || !recipients.length) {
            failed(new Error("No application subscribes to " + mtype));
            return;
          }
          onAccepted(recipients);
        },
        failed
      );
    };
    connector.runWithConnection(send, failed);
  }

  function absoluteUrl(relative) {
    return new URL(relative, window.location.href).href;
  }

  function downloadUrl(url) {
    var anchor = document.createElement("a");
    anchor.href = url;
    anchor.rel = "noreferrer noopener";
    try {
      var target = new URL(url, window.location.href);
      if (target.origin === window.location.origin ||
          target.protocol === "file:") {
        anchor.download = target.pathname.split("/").pop() || "state.jhv";
      }
    } catch (error) {
      /* The browser will handle an unusual but valid link itself. */
    }
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  }

  function clearPendingState(requestId) {
    var pending = pendingStateLoads[requestId];
    if (!pending) {
      return null;
    }
    window.clearTimeout(pending.timer);
    delete pendingStateLoads[requestId];
    return pending;
  }

  function handleStateCompletion(senderId, message) {
    var params = message && message["samp.params"]
      ? message["samp.params"]
      : {};
    var pending = clearPendingState(params.requestId || "");
    if (!pending) {
      return;
    }
    if (params.status === "success") {
      toast("Loaded " + pending.label + " in JHelioviewer.", "success");
      return;
    }
    toast(
      "JHelioviewer could not load " + pending.label +
        (params.message ? ": " + params.message : "."),
      "warn"
    );
  }

  function rememberPendingState(requestId, label) {
    pendingStateLoads[requestId] = {
      label: label,
      timer: window.setTimeout(function () {
        if (!clearPendingState(requestId)) {
          return;
        }
        toast(
          "JHelioviewer accepted " + label +
            " but did not confirm that the state finished loading.",
          "warn"
        );
      }, 30000)
    };
  }

  /*
   * A sequence without a validated JHelioviewer source gets no action at all.
   * The occulter products share their data name with the normal FSI channels,
   * so any state built for them would quietly load normal full-disk images
   * instead of the occulted observation. Showing nothing is correct; showing
   * the wrong Sun is not.
   */
  function stateAvailable(item) {
    return Boolean(item.state);
  }

  function unsupportedReason(item) {
    if (item.stateStatus === "unsupported") {
      return "No JHelioviewer source is available for " +
        productOf(item).label + ", so no state is offered.";
    }
    return "No JHelioviewer state has been generated for this sequence yet.";
  }

  /*
   * Why the viewer did not take the state, in the reader's terms. The three
   * transports fail for different reasons and only one of them is fixable
   * with a serve command, so they must not share a sentence.
   */
  function noHubReason(stateLabel) {
    if (!isServed) {
      return "This file-system page cannot send SAMP messages. The state " +
        "for " + stateLabel + " was downloaded; use the served-page command " +
        "above for direct loading.";
    }
    if (isPublic) {
      return "JHelioviewer did not answer, so " + stateLabel + " was " +
        "downloaded instead — open it in JHelioviewer. For one-click " +
        "loading, run JHelioviewer and use Firefox, Chrome or Edge; Chrome " +
        "asks once for local network access, and Safari cannot do Web SAMP.";
    }
    return "JHelioviewer did not accept " + stateLabel + ", so it was " +
      "downloaded instead. Start JHelioviewer and use the hub badge to " +
      "check again.";
  }

  function openStateInJHelioviewer(item, statePath, label) {
    if (!statePath) {
      toast(unsupportedReason(item), "warn");
      return;
    }
    var stateLabel = label || item.id;
    var url = absoluteUrl(statePath);
    if (connector) {
      var requestId = stateLabel + "-" + String(Date.now());
      toast("Connecting to JHelioviewer for " + stateLabel + "…");
      rememberPendingState(requestId, stateLabel);
      sampSend(
        payload.jhelioviewer.stateMtype,
        { url: url, requestId: requestId },
        function () {
          toast(
            "JHelioviewer received " + stateLabel +
              "; waiting for the state to finish loading."
          );
        },
        function () {
          clearPendingState(requestId);
          /*
           * The hub did not answer. Rather than tell the reader to go and
           * find a download button, take the action they asked for and say
           * what happened: on the published site the state URL is public, so
           * the downloaded file opens in JHelioviewer unchanged.
           */
          downloadUrl(url);
          toast(noHubReason(stateLabel), "warn");
        }
      );
      return;
    }
    downloadUrl(url);
    toast(noHubReason(stateLabel), "warn");
  }

  /* A normal sequence and the short observations taken alongside it, in
   * one state and two panels. The label names what is added, so it reads
   * the same from either side. */
  function pairLabel(item) {
    return isShort(item)
      ? "Open with normal exposures"
      : "Open with short exposures";
  }

  function openPairInJHelioviewer(item) {
    if (item && item.pairState) {
      openStateInJHelioviewer(
        item,
        item.pairState,
        item.id + (isShort(item)
          ? " with normal exposures"
          : " with short exposures")
      );
    }
  }

  function openInJHelioviewer(item) {
    if (!stateAvailable(item)) {
      toast(unsupportedReason(item), "warn");
      return;
    }
    openStateInJHelioviewer(item, item.state, item.id);
  }

  function contextRequestUrl(item, dataset) {
    var endpoint = payload.jhelioviewer
      ? payload.jhelioviewer.sidcRequestEndpoint
      : "";
    if (!endpoint) {
      return "";
    }
    var url = new URL(endpoint, window.location.href);
    url.searchParams.set("startTime", item.start);
    url.searchParams.set("endTime", item.end);
    url.searchParams.set("dataset", dataset);
    return url.href;
  }

  function addFsiContext(item, dataset) {
    var url = contextRequestUrl(item, dataset);
    if (!url) {
      toast("No SIDC context-request endpoint is configured.", "warn");
      return;
    }
    if (connector) {
      toast("Connecting to JHelioviewer for " + dataset + " context…");
      sampSend(
        payload.jhelioviewer.requestMtype,
        { url: url },
        function () {
          toast("Sent " + dataset + " context to JHelioviewer.", "success");
        },
        function () {
          toast(
            "JHelioviewer did not accept the " + dataset +
              " context request.",
            "warn"
          );
        }
      );
      return;
    }
    downloadUrl(url);
    toast(
      "This file-system page cannot send SAMP messages. The " + dataset +
        " context request was downloaded; serve the page over HTTP for " +
        "direct loading.",
      "warn"
    );
  }

  /* ------------------------------------------------------------- panels */

  var SVG_NS = "http://www.w3.org/2000/svg";
  /*
   * The viewBox tracks the container's own pixel width, so one axis unit is
   * one CSS pixel. Widening the window — or taking a figure full screen —
   * then lengthens the time axis instead of magnifying the same drawing,
   * which is the only way extra width separates sequences rather than just
   * enlarging them. It also renders the stylesheet's type at the size it is
   * written. The floor keeps a narrow window scaled up rather than cramped.
   */
  var PANEL_MIN_WIDTH = 760;
  var PANEL_MAX_WIDTH = 2400;
  /* One width per figure, not one for both: expanding the ribbon widens its
     container and leaves the explorer at the page width, and each has to be
     drawn at the width it actually has. They agree whenever both are inline,
     which is when their axes are read against each other. */
  var panelWidth = 1000;
  var ribbonWidth = 1000;
  var PANEL_LEFT = 64;
  var PANEL_RIGHT = 16;
  var PANEL_TOP = 20;
  var PANEL_BOTTOM = 10;
  var AXIS_STRIP = 20;
  var HIT_RADIUS = 14;

  var PANEL_HEIGHTS = {
    distance: 130,
    latitude: 130,
    angle: 130,
    duration: 140
  };

  /* Products sorted by descending count, used only for drawing order. */
  var paintOrder = products.slice().sort(function (a, b) {
    return (b.count || 0) - (a.count || 0);
  });

  var track = payload.track || {};
  var trackGeometry = track.geometry || {};
  var xDomain = null;
  var panelIndex = [];
  var showContext = true;

  function measureHostWidth(host, fallback) {
    var measured = host ? Math.round(host.clientWidth) : 0;
    if (!measured) {
      return fallback;
    }
    return Math.max(PANEL_MIN_WIDTH, Math.min(PANEL_MAX_WIDTH, measured));
  }

  function measurePanelWidth() {
    return measureHostWidth(el.panels, panelWidth);
  }

  function measureRibbonWidth() {
    return measureHostWidth(el.ribbonHost, ribbonWidth);
  }

  /* --------------------------------------------------------- time zoom
   *
   * The explorer panels and the ribbon share one time axis, so they share
   * one zoom: closing in on a week in the explorer closes the ribbon in on
   * the same week, and the two stay readable against each other.
   *
   * Zooming narrows the domain the axis maps onto its pixels rather than
   * scaling the finished drawing. Marks keep their size while the sequences
   * move apart, which is what makes one of 3 430 sequences hoverable and
   * clickable; magnifying the picture would leave them exactly as crowded.
   * The centre is clamped so the window always stays inside the mission, so
   * a zoomed view can be panned but never lost.
   */
  var TIME_ZOOM_MAX = 400;
  var timeZoom = { k: 1, cx: 0.5 };

  function clampTimeZoom() {
    var half;
    timeZoom.k = Math.min(TIME_ZOOM_MAX, Math.max(1, timeZoom.k));
    half = 0.5 / timeZoom.k;
    timeZoom.cx = Math.min(1 - half, Math.max(half, timeZoom.cx));
  }

  function viewDomain() {
    if (xDomain === null) {
      return null;
    }
    var full = xDomain.max - xDomain.min;
    var span = full / timeZoom.k;
    var mid = xDomain.min + timeZoom.cx * full;
    return { min: mid - span / 2, max: mid + span / 2 };
  }

  /* Zoom about the pointer: the instant under `fraction` of the visible
   * window is the one that does not move. */
  function zoomTimeAt(factor, fraction) {
    var before = timeZoom.k;
    var anchor = timeZoom.cx - 0.5 / before + fraction / before;
    timeZoom.k = Math.min(TIME_ZOOM_MAX, Math.max(1, before * factor));
    if (timeZoom.k === before) {
      return false;
    }
    timeZoom.cx = anchor + 0.5 / timeZoom.k - fraction / timeZoom.k;
    clampTimeZoom();
    return true;
  }

  function panTime(fraction) {
    timeZoom.cx -= fraction / timeZoom.k;
    clampTimeZoom();
  }

  function makeXScale(left, right) {
    var domain = viewDomain();
    var span = domain ? domain.max - domain.min : 1;
    return function (stamp) {
      return left + ((stamp - domain.min) / span) * (right - left);
    };
  }

  var MONTHS = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"
  ];

  /* Time ticks that survive zooming: years across the whole mission, then
   * quarters, months, and days as the window closes in. */
  /* A zoomed window must never be undated: its first tick names the year,
   * and so does any tick on 1 January. Every other tick stays short. */
  function withYear(ticks) {
    if (ticks.length && !/^\d{4}$/.test(ticks[0].label) &&
        !/ \d{4}$/.test(ticks[0].label)) {
      ticks[0].label += " " + new Date(ticks[0].t).getUTCFullYear();
    }
    return ticks;
  }

  function timeTicks(low, high) {
    var out = [];
    var span = high - low;
    var years = span / (365.25 * 86400000);
    var start = new Date(low);
    var year = start.getUTCFullYear();
    var month;
    var step;
    var stamp;
    var day;
    if (years > 0.35) {
      step = years > 3 ? 12 : (years > 1.4 ? 3 : 1);
      month = Math.floor(start.getUTCMonth() / step) * step;
      while (true) {
        stamp = Date.UTC(year, month, 1);
        if (stamp > high) {
          break;
        }
        if (stamp >= low) {
          out.push({
            t: stamp,
            label: month === 0 ? String(year) : MONTHS[month]
          });
        }
        month += step;
        while (month > 11) {
          month -= 12;
          year += 1;
        }
      }
      return withYear(out);
    }
    step = span > 60 * 86400000 ? 10 : (span > 14 * 86400000 ? 2 : 1);
    stamp = Date.UTC(year, start.getUTCMonth(), start.getUTCDate());
    while (stamp <= high) {
      if (stamp >= low) {
        day = new Date(stamp);
        out.push({
          t: stamp,
          label: MONTHS[day.getUTCMonth()] + " " + day.getUTCDate() +
            (day.getUTCMonth() === 0 && day.getUTCDate() === 1
              ? " " + day.getUTCFullYear()
              : "")
        });
      }
      stamp += step * 86400000;
    }
    return withYear(out);
  }

  function svgNode(name, attributes) {
    var node = document.createElementNS(SVG_NS, name);
    Object.keys(attributes || {}).forEach(function (key) {
      node.setAttribute(key, attributes[key]);
    });
    return node;
  }

  function finiteNumbers(values) {
    return (values || []).filter(function (value) {
      return typeof value === "number" && isFinite(value);
    });
  }

  function extentOf(lists) {
    var low = Infinity;
    var high = -Infinity;
    lists.forEach(function (values) {
      finiteNumbers(values).forEach(function (value) {
        if (value < low) {
          low = value;
        }
        if (value > high) {
          high = value;
        }
      });
    });
    return low <= high ? { min: low, max: high } : null;
  }

  function panelItems(field) {
    return sequences.filter(function (item) {
      return timeOf(item) !== null &&
        typeof item[field] === "number" && isFinite(item[field]);
    });
  }

  function computeXDomain() {
    var stamps = [];
    sequences.forEach(function (item) {
      var start = timeOf(item);
      if (start !== null) {
        stamps.push(start);
      }
      if (typeof item.t1 === "number") {
        stamps.push(item.t1);
      }
    });
    var extent = extentOf([stamps, trackGeometry.t]);
    if (extent === null) {
      return null;
    }
    var pad = Math.max((extent.max - extent.min) * 0.015, 86400000);
    return { min: extent.min - pad, max: extent.max + pad };
  }

  /*
   * Log axes for duration only. The catalogue spans single snapshots and
   * multi-hour campaigns; on a linear axis every short sequence collapses onto
   * the baseline and the structure disappears.
   */
  function isLogPanel(panel) {
    return panel.scale === "log";
  }

  function computeYDomain(panel, items) {
    var values = items.map(function (item) {
      return item[panel.field];
    });
    if (panel.key === "distance") {
      var distances = extentOf([values, trackGeometry.distanceAu]);
      if (distances === null) {
        return { min: 0, max: 1 };
      }
      var low = Math.floor(distances.min * 20) / 20;
      var high = Math.ceil(distances.max * 20) / 20;
      return { min: low, max: high > low ? high : low + 0.05 };
    }
    if (panel.key === "latitude") {
      var latitudes = extentOf([values, trackGeometry.b0Deg]);
      var reach = latitudes === null
        ? 10
        : Math.max(Math.abs(latitudes.min), Math.abs(latitudes.max));
      var limit = Math.max(Math.ceil(reach), 5);
      return { min: -limit, max: limit };
    }
    if (panel.key === "angle") {
      return { min: 0, max: 180 };
    }
    var spans = extentOf([values]);
    if (spans === null) {
      return { min: 0, max: 1 };
    }
    if (isLogPanel(panel)) {
      var lowExponent = Math.floor(
        Math.log(Math.max(spans.min, 1)) / Math.LN10
      );
      var highExponent = Math.ceil(
        Math.log(Math.max(spans.max, 10)) / Math.LN10
      );
      return {
        min: Math.pow(10, lowExponent),
        max: Math.pow(10, Math.max(highExponent, lowExponent + 1))
      };
    }
    return { min: 0, max: spans.max };
  }

  function tickValues(panel, domain) {
    var ticks = [];
    var value;
    if (panel.key === "angle") {
      return [0, 45, 90, 135, 180];
    }
    if (panel.key === "latitude") {
      var step = domain.max / 2;
      for (value = -domain.max; value <= domain.max + 0.001; value += step) {
        ticks.push(value);
      }
      return ticks;
    }
    if (isLogPanel(panel)) {
      for (value = domain.min; value <= domain.max * 1.001; value *= 10) {
        ticks.push(value);
      }
      return ticks;
    }
    var linear = (domain.max - domain.min) / 4;
    if (!isFinite(linear) || linear <= 0) {
      return [domain.min, domain.max];
    }
    for (value = domain.min; value <= domain.max + linear * 0.001;
         value += linear) {
      ticks.push(value);
    }
    return ticks;
  }

  function tickLabel(panel, value) {
    if (panel.key === "distance") {
      return value.toFixed(2);
    }
    if (isLogPanel(panel)) {
      if (value >= 3600) {
        return Math.round(value / 3600) + " h";
      }
      if (value >= 60) {
        return Math.round(value / 60) + " min";
      }
      return String(Math.round(value));
    }
    return String(Math.round(value));
  }

  function linePath(times, values, xScale, yScale) {
    var parts = [];
    var count = Math.min((times || []).length, (values || []).length);
    var pending = true;
    for (var index = 0; index < count; index += 1) {
      var value = values[index];
      if (typeof value !== "number" || !isFinite(value)) {
        pending = true;
        continue;
      }
      parts.push(
        (pending ? "M" : "L") + xScale(times[index]).toFixed(1) +
        " " + yScale(value).toFixed(1)
      );
      pending = false;
    }
    return parts.join(" ");
  }

  /*
   * Every mark of one product becomes a single path of hair-length subpaths.
   * At this inventory size a node per sequence would be thousands of elements
   * per panel and a rebuild on every filter change; picking is done against
   * the data instead, which is both faster and exact.
   */
  function dotsPathFrom(points) {
    var parts = [];
    points.forEach(function (point) {
      parts.push(
        "M" + point.x.toFixed(1) + " " + point.y.toFixed(1) + "l0.01 0"
      );
    });
    return parts.join("");
  }

  function buildPanels() {
    var host = el.panels;
    if (!host) {
      return;
    }
    host.textContent = "";
    panelIndex = [];
    panelWidth = measurePanelWidth();
    xDomain = computeXDomain();
    var panels = (payload.panels || []).filter(function (panel) {
      return PANEL_HEIGHTS[panel.key] !== undefined;
    });
    if (xDomain === null || !panels.length) {
      return;
    }
    panels.forEach(function (panel, index) {
      host.appendChild(drawPanel(panel, index === panels.length - 1));
    });
    host.setAttribute("data-context", showContext ? "on" : "off");
    updatePanels();
    paintTimeCursor();
    paintSelection();
  }

  function drawPanel(panel, isLast) {
    var items = panelItems(panel.field);
    var domain = computeYDomain(panel, items);
    var body = PANEL_HEIGHTS[panel.key];
    var height = body + (isLast ? AXIS_STRIP : 0);
    var plotLeft = PANEL_LEFT;
    var plotRight = panelWidth - PANEL_RIGHT;
    var plotTop = PANEL_TOP;
    var plotBottom = body - PANEL_BOTTOM;

    var svg = svgNode("svg", {
      class: "chart panel",
      "data-panel": panel.key,
      width: panelWidth,
      height: height,
      viewBox: "0 0 " + panelWidth + " " + height,
      role: "img",
      "aria-label": panel.axisTitle,
      "aria-describedby": "chart-desc"
    });

    var xScale = makeXScale(plotLeft, plotRight);
    var yScale;
    if (isLogPanel(panel)) {
      var logMin = Math.log(domain.min);
      var logMax = Math.log(domain.max);
      yScale = function (value) {
        var safe = Math.max(value, domain.min);
        return plotBottom -
          ((Math.log(safe) - logMin) / (logMax - logMin)) *
          (plotBottom - plotTop);
      };
    } else {
      yScale = function (value) {
        return plotBottom -
          ((value - domain.min) / (domain.max - domain.min)) *
          (plotBottom - plotTop);
      };
    }

    var grid = svgNode("g", {});
    tickValues(panel, domain).forEach(function (value) {
      var y = yScale(value);
      grid.appendChild(svgNode("line", {
        class: "grid-line",
        x1: plotLeft,
        x2: plotRight,
        y1: y,
        y2: y
      }));
      var label = svgNode("text", {
        class: "tick-label",
        x: plotLeft - 8,
        y: y + 3.5,
        "text-anchor": "end"
      });
      label.textContent = tickLabel(panel, value);
      grid.appendChild(label);
    });
    svg.appendChild(grid);

    var years = svgNode("g", {});
    svg.appendChild(years);

    /*
     * The ecliptic itself is a physical reference, not a criterion, so the
     * latitude panel marks zero and nothing else. This page selects nothing;
     * drawing a dashed level here would invent a boundary that this catalogue
     * does not have.
     */
    if (panel.key === "latitude") {
      svg.appendChild(svgNode("line", {
        class: "zero-line",
        x1: plotLeft,
        x2: plotRight,
        y1: yScale(0),
        y2: yScale(0)
      }));
    }

    /* Zoomed in, the track and the marks run past the axis, so everything
       in data space is drawn inside a clip and stops at the plot edge. */
    var clipId = "panel-clip-" + panel.key;
    var defs = svgNode("defs", {});
    var clip = svgNode("clipPath", { id: clipId });
    clip.appendChild(svgNode("rect", {
      x: plotLeft,
      y: plotTop,
      width: plotRight - plotLeft,
      height: plotBottom - plotTop
    }));
    defs.appendChild(clip);
    svg.appendChild(defs);
    var plot = svgNode("g", { "clip-path": "url(#" + clipId + ")" });
    svg.appendChild(plot);

    /* Context is the daily orbit track only: on this page the catalogue
     * population and the marks are the same sequences, so drawing it twice
     * would just thicken every point. */
    var context = svgNode("g", { class: "context" });
    var contextCurves = [];
    if (trackGeometry.t) {
      var curves = [];
      if (panel.key === "angle") {
        curves.push({ values: trackGeometry.earthAngleDeg, kind: "earth" });
        curves.push({ values: trackGeometry.staAngleDeg, kind: "stereo" });
      } else if (panel.track && trackGeometry[panel.track]) {
        curves.push({ values: trackGeometry[panel.track], kind: "orbit" });
      }
      curves.forEach(function (curve) {
        var node = svgNode("path", {
          class: "orbit-line",
          "data-kind": curve.kind,
          d: linePath(trackGeometry.t, curve.values, xScale, yScale)
        });
        context.appendChild(node);
        contextCurves.push({ node: node, values: curve.values });
      });
    }
    if (context.childNodes.length) {
      plot.appendChild(context);
    }

    var points = items.map(function (item) {
      return {
        item: item,
        x: xScale(timeOf(item)),
        y: yScale(item[panel.field])
      };
    });

    var dimmed = svgNode("path", { class: "series series--dim", d: "" });
    plot.appendChild(dimmed);
    var seriesPaths = {};
    /* Paint order, not colour, handles over-plotting: the largest products go
     * down first so the smaller ones stay visible on top. Colour still follows
     * the product, so a filter never repaints a series. */
    paintOrder.forEach(function (product) {
      var path = svgNode("path", {
        class: "series",
        "data-product": product.key,
        "data-shape": product.shape === "square" ? "square" : "round",
        d: ""
      });
      plot.appendChild(path);
      seriesPaths[product.key] = path;
    });

    /* Parked off-plot and hidden with the SVG presentation attribute: the
     * HTML `hidden` attribute has no effect on an SVG shape in Chrome. */
    var cursor = svgNode("circle", {
      class: "point cursor-mark",
      cx: -50,
      cy: -50,
      r: 5.4,
      visibility: "hidden"
    });
    /* The sequence the dock is holding. A node of its own rather than a
     * second use of the cursor above, because the two coexist: the pointer
     * can be anywhere, or nowhere, while a sequence is held. Drawn under
     * the cursor so a held sequence that is also pointed at still shows
     * which of the two marks is following the pointer. */
    var selection = svgNode("circle", {
      class: "selection-mark",
      cx: -50,
      cy: -50,
      r: 8.5,
      visibility: "hidden"
    });
    plot.appendChild(selection);
    plot.appendChild(cursor);

    /* One instant, marked in every figure at once. It is placed from the
       shared cursor time by `paintTimeCursor`, never from this panel's own
       pointer, so all five rules are the same instant by construction.
       Clipped with the marks, so a zoomed rule stops at the plot edge. */
    var timeRule = svgNode("line", {
      class: "time-cursor",
      x1: -50,
      x2: -50,
      y1: plotTop,
      y2: plotBottom,
      visibility: "hidden"
    });
    plot.appendChild(timeRule);

    var surface = svgNode("rect", {
      class: "hit-surface",
      x: plotLeft,
      y: plotTop,
      width: plotRight - plotLeft,
      height: plotBottom - plotTop,
      fill: "transparent"
    });
    svg.appendChild(surface);

    svg.appendChild(svgNode("line", {
      class: "axis-line",
      x1: plotLeft,
      x2: plotRight,
      y1: plotBottom,
      y2: plotBottom
    }));

    var axisTitle = svgNode("text", {
      class: "axis-title",
      x: 0,
      y: plotTop - 8
    });
    axisTitle.textContent = panel.axisTitle;
    svg.appendChild(axisTitle);

    var entry = {
      panel: panel,
      svg: svg,
      points: points,
      dimmed: dimmed,
      seriesPaths: seriesPaths,
      cursor: cursor,
      selection: selection,
      timeRule: timeRule,
      width: panelWidth,
      height: height,
      plotLeft: plotLeft,
      plotRight: plotRight,
      plotTop: plotTop,
      plotBottom: plotBottom,
      yScale: yScale,
      years: years,
      contextCurves: contextCurves,
      isLast: isLast
    };
    panelIndex.push(entry);
    paintTimeAxis(entry, xScale);
    attachTimeZoom(entry, surface, "explorer", function (event) {
      return nearestPoint(entry, event);
    });

    surface.addEventListener("pointermove", function (event) {
      var found = timeDragging ? null : nearestPoint(entry, event);
      if (found) {
        setCursor(found.item.id);
        showTooltip(found.item, entry, found);
      } else {
        setCursor(null);
        hideTooltip();
      }
      trackTimeCursor(entry, event);
    });
    surface.addEventListener("pointerleave", function () {
      setCursor(null);
      hideTooltip();
    });
    surface.addEventListener("click", function (event) {
      if (panSuppressesClick) {
        panSuppressesClick = false;
        return;
      }
      var found = nearestPoint(entry, event);
      if (found) {
        openDetail(found.item.id);
      }
    });

    var figure = document.createElement("figure");
    figure.className = "panel-figure";
    figure.appendChild(svg);
    var caption = document.createElement("figcaption");
    caption.className = "panel-figure__caption";
    caption.textContent = panel.caption || "";
    figure.appendChild(caption);
    return figure;
  }

  /* The time axis is data, not chrome: it is rebuilt whenever the window
   * on the mission changes, so its ticks are always the ones the current
   * span can carry — years across the mission, days across a week. */
  function paintTimeAxis(entry, xScale) {
    var domain = viewDomain();
    var scale = xScale || makeXScale(entry.plotLeft, entry.plotRight);
    entry.years.textContent = "";
    if (!domain) {
      return;
    }
    timeTicks(domain.min, domain.max).forEach(function (tick) {
      var x = scale(tick.t);
      entry.years.appendChild(svgNode("line", {
        class: "grid-line",
        x1: x,
        x2: x,
        y1: entry.plotTop,
        y2: entry.plotBottom
      }));
      if (!entry.isLast) {
        return;
      }
      var label = svgNode("text", {
        class: "tick-label",
        x: x,
        y: entry.plotBottom + 17,
        "text-anchor": "middle"
      });
      label.textContent = tick.label;
      entry.years.appendChild(label);
    });
  }

  /* A plain wheel belongs to the page: these figures are tall and a reader
   * scrolling past one must not have it zoom instead. Zooming takes the
   * modifier the platform already uses for zooming — which a trackpad pinch
   * sends on its own — or full screen, where there is no page left to
   * scroll. */
  var expandedFigure = null;
  var timeDragging = false;
  var panSuppressesClick = false;

  function wheelZooms(figureKey, event) {
    return Boolean(
      event.ctrlKey || event.metaKey || expandedFigure === figureKey
    );
  }

  /* Wire one plot surface to the shared time zoom. `pick` reports what is
   * under the pointer, so a double-click on a sequence opens it instead of
   * resetting the view; a drag that moved is a pan, and never opens the
   * sequence it finished over. */
  function attachTimeZoom(host, surface, figureKey, pick) {
    var drag = null;

    function fractionAt(event) {
      var rect = host.svg.getBoundingClientRect();
      var span = host.plotRight - host.plotLeft;
      if (!rect.width || span <= 0) {
        return 0.5;
      }
      var x = (event.clientX - rect.left) / rect.width * host.width;
      return Math.min(1, Math.max(0, (x - host.plotLeft) / span));
    }

    surface.addEventListener("wheel", function (event) {
      if (!wheelZooms(figureKey, event)) {
        return;
      }
      event.preventDefault();
      if (zoomTimeAt(
        event.deltaY > 0 ? 1 / 1.18 : 1.18,
        fractionAt(event)
      )) {
        repaintTime();
      }
    }, { passive: false });

    surface.addEventListener("pointerdown", function (event) {
      if (event.button !== 0) {
        return;
      }
      panSuppressesClick = false;
      drag = { x: event.clientX, cx: timeZoom.cx, moved: 0 };
      /* Capture only keeps a drag alive once the pointer leaves the plot;
         a pointer the browser will not give up is a reason to pan without
         it, never a reason to abandon the drag. */
      try {
        surface.setPointerCapture(event.pointerId);
      } catch (error) {
        drag.uncaptured = true;
      }
    });

    surface.addEventListener("pointermove", function (event) {
      if (!drag) {
        return;
      }
      var rect = host.svg.getBoundingClientRect();
      var pixels = (host.plotRight - host.plotLeft) *
        (rect.width / host.width);
      var dx = event.clientX - drag.x;
      drag.moved = Math.max(drag.moved, Math.abs(dx));
      if (drag.moved < 3 || pixels <= 0) {
        return;
      }
      timeDragging = true;
      timeZoom.cx = drag.cx;
      panTime(dx / pixels);
      repaintTime();
    });

    function endDrag() {
      if (!drag) {
        return;
      }
      panSuppressesClick = drag.moved >= 3;
      timeDragging = false;
      drag = null;
    }

    surface.addEventListener("pointerup", endDrag);
    surface.addEventListener("pointercancel", endDrag);

    surface.addEventListener("dblclick", function (event) {
      if (timeZoom.k === 1 || (pick && pick(event))) {
        return;
      }
      resetTimeZoom();
    });
  }

  /* One pass over every mark, bar, orbit curve and tick after the window on
   * the mission changed. Nothing is rebuilt: the same nodes are re-placed,
   * which is what keeps a zoom at this catalogue size interactive. */
  function repaintTime() {
    if (xDomain === null) {
      return;
    }
    panelIndex.forEach(function (entry) {
      var scale = makeXScale(entry.plotLeft, entry.plotRight);
      entry.points.forEach(function (point) {
        point.x = scale(timeOf(point.item));
      });
      entry.contextCurves.forEach(function (curve) {
        curve.node.setAttribute(
          "d",
          linePath(trackGeometry.t, curve.values, scale, entry.yScale)
        );
      });
      paintTimeAxis(entry, scale);
    });
    repaintRibbonTime();
    updatePanels();
    updateRibbon();
    /* The time cursor is a time, not a pixel, so a zoom moves the axis under
       it and leaves it on the instant it was placed at - which is what makes
       zooming in on a held cursor a way of examining that instant. Only its
       placement and the span one pixel now covers are recomputed. */
    paintTimeCursor();
    updateCursorReadout();
    /* The held sequence is a sequence, not a pixel: the axis moved under its
       ring, so the ring is placed again rather than dropped. */
    paintSelection();
    /* The marks moved out from under the pointer, so the highlight and its
       chip are dropped rather than left pointing at the wrong sequence; the
       next pointer move puts them back. */
    setCursor(null);
    hideTooltip();
    hideRibbonTooltip();
    updateZoomChrome();
  }

  function resetTimeZoom() {
    timeZoom.k = 1;
    timeZoom.cx = 0.5;
    repaintTime();
  }

  /* The wheel zooms about the pointer, because that is where the reader is
   * looking. These buttons are away from the plot, so they zoom about the
   * time cursor when one is placed and about the middle of the view when one
   * is not: closing in on a marked instant must not be the thing that loses
   * it off the edge of the axis. */
  function stepTimeZoom(factor) {
    if (zoomTimeAt(factor, cursorFraction())) {
      repaintTime();
    }
  }

  /* Full screen takes the whole document, not the section: a browser
   * renders nothing outside the fullscreen element, and the detail dialog,
   * the toast and the hub pill all live outside these two sections. The
   * section is laid over the page by class instead, so a figure still fills
   * the window when the Fullscreen API is unavailable or refused. */
  function requestFullscreen(on) {
    var root = document.documentElement;
    var result = null;
    try {
      if (on && !document.fullscreenElement && root.requestFullscreen) {
        result = root.requestFullscreen();
      } else if (!on && document.fullscreenElement &&
                 document.exitFullscreen) {
        result = document.exitFullscreen();
      }
    } catch (error) {
      result = null;
    }
    if (result && result.catch) {
      result.catch(function () {
        return null;
      });
    }
  }

  /* Rebuild at the container's new width. The figures are re-laid rather
   * than stretched, so a wider window buys axis length instead of
   * magnification; the zoom, the filters and the selection all survive it,
   * because every one of them is read afresh out of the state. */
  function refitFigures() {
    /* Width decides the axis length, the ribbon's lane height decides how
       much of the window its lanes fill; any of the three changing is a
       refit. */
    if (measurePanelWidth() === panelWidth &&
        measureRibbonWidth() === ribbonWidth &&
        Math.round(ribbonLaneFor(products.length)) ===
          Math.round(ribbonLane)) {
      return;
    }
    buildPanels();
    buildRibbon();
    updateZoomChrome();
  }

  function setExpandedFigure(key) {
    expandedFigure = key || null;
    Array.prototype.forEach.call(
      document.querySelectorAll("[data-expand]"),
      function (button) {
        var on = button.getAttribute("data-expand") === expandedFigure;
        button.setAttribute("aria-pressed", on ? "true" : "false");
        button.textContent = on ? "Exit full screen" : "Full screen";
      }
    );
    Array.prototype.forEach.call(
      document.querySelectorAll("[data-figure]"),
      function (section) {
        var on = section.getAttribute("data-figure") === expandedFigure;
        var hint = section.querySelector(".figure-tools__hint");
        section.classList[on ? "add" : "remove"]("card-block--expanded");
        if (!hint) {
          return;
        }
        if (!hint.hasAttribute("data-hint-rest")) {
          hint.setAttribute("data-hint-rest", hint.textContent);
        }
        hint.textContent = on
          ? hint.getAttribute("data-hint-full") ||
            hint.getAttribute("data-hint-rest")
          : hint.getAttribute("data-hint-rest");
      }
    );
    document.documentElement.classList[expandedFigure ? "add" : "remove"](
      "is-expanded"
    );
    requestFullscreen(Boolean(expandedFigure));
    /* The class alone already changed the container's width, and measuring
       forces the layout that proves it, so the refit is done now rather than
       left to an animation frame that a hidden tab never runs. Going full
       screen changes the viewport a second time when the browser chrome
       goes; that arrives as a resize, and the refit is a no-op at an
       unchanged width. */
    refitFigures();
    /* Whichever figure is now on the screen sets the span one pixel of the
       axis covers, and the readout states that span. */
    updateCursorReadout();
  }

  function updateZoomChrome() {
    var label = (timeZoom.k >= 9.95
      ? timeZoom.k.toFixed(0)
      : timeZoom.k.toFixed(1)) + "×";
    Array.prototype.forEach.call(
      document.querySelectorAll("[data-zoom-readout]"),
      function (node) {
        node.textContent = label;
      }
    );
    Array.prototype.forEach.call(
      document.querySelectorAll("[data-zoom-reset]"),
      function (node) {
        node.disabled = timeZoom.k === 1;
      }
    );
  }

  /* Nearest visible sequence to the pointer, in viewBox coordinates. */
  function nearestPoint(entry, event) {
    var rect = entry.svg.getBoundingClientRect();
    if (!rect.width || !rect.height) {
      return null;
    }
    var x = (event.clientX - rect.left) / rect.width * entry.width;
    var y = (event.clientY - rect.top) / rect.height * entry.height;
    var best = null;
    var bestDistance = HIT_RADIUS * HIT_RADIUS;
    var candidates = entry.points;
    for (var index = 0; index < candidates.length; index += 1) {
      var point = candidates[index];
      if (!visibleIds[point.item.id]) {
        continue;
      }
      var dx = point.x - x;
      var dy = point.y - y;
      var distance = dx * dx + dy * dy;
      if (distance <= bestDistance) {
        bestDistance = distance;
        best = point;
      }
    }
    return best;
  }

  /* Where one sequence was laid out in this panel, or null when it has no
   * point here. The hover cursor and the held selection ask the same
   * question of the same laid-out points, so they ask it in one place. */
  function pointFor(entry, id) {
    if (!id) {
      return null;
    }
    for (var index = 0; index < entry.points.length; index += 1) {
      if (entry.points[index].item.id === id) {
        return entry.points[index];
      }
    }
    return null;
  }

  /* The same question of the ribbon: which bar, in which lane. */
  function ribbonItemFor(id) {
    if (!ribbon || !id) {
      return null;
    }
    for (var lane = 0; lane < ribbon.lanes.length; lane += 1) {
      var items = ribbon.lanes[lane].items;
      for (var k = 0; k < items.length; k += 1) {
        if (items[k].item.id === id) {
          return items[k];
        }
      }
    }
    return null;
  }

  function setCursor(id) {
    setRibbonCursor(id);
    panelIndex.forEach(function (entry) {
      var match = pointFor(entry, id);
      if (!match) {
        entry.cursor.setAttribute("visibility", "hidden");
        return;
      }
      entry.cursor.setAttribute("visibility", "visible");
      entry.cursor.setAttribute("cx", match.x.toFixed(1));
      entry.cursor.setAttribute("cy", match.y.toFixed(1));
      entry.cursor.setAttribute("fill", productColour(productOf(match.item)));
    });
  }

  /* The ribbon and the explorer share one hovered sequence, so pointing at a
   * bar also marks it in every panel and the other way round. */
  function setRibbonCursor(id) {
    if (!ribbon) {
      return;
    }
    var match = ribbonItemFor(id);
    if (!match) {
      ribbon.cursor.setAttribute("visibility", "hidden");
      return;
    }
    ribbon.cursor.setAttribute("visibility", "visible");
    ribbon.cursor.setAttribute("x", (match.x - 1).toFixed(1));
    ribbon.cursor.setAttribute("y", (match.y - 1.5).toFixed(1));
    ribbon.cursor.setAttribute("width", (match.w + 2).toFixed(1));
    ribbon.cursor.setAttribute("height", (match.h + 3).toFixed(1));
  }

  /* The held sequence, ringed where it sits in every panel and in its
   * ribbon lane. Placed from the same laid-out points the marks are drawn
   * from, so anything that moves the marks - a zoom, a refit, a rebuild -
   * repaints it too. A sequence the filters have dimmed keeps its ring: a
   * filter changing must never silently drop what the reader is holding. */
  function paintSelection() {
    panelIndex.forEach(function (entry) {
      var match = pointFor(entry, state.selectedId);
      if (!match) {
        entry.selection.setAttribute("visibility", "hidden");
        return;
      }
      entry.selection.setAttribute("visibility", "visible");
      entry.selection.setAttribute("cx", match.x.toFixed(1));
      entry.selection.setAttribute("cy", match.y.toFixed(1));
    });
    if (!ribbon) {
      return;
    }
    var bar = ribbonItemFor(state.selectedId);
    if (!bar) {
      ribbon.selection.setAttribute("visibility", "hidden");
      return;
    }
    ribbon.selection.setAttribute("visibility", "visible");
    /* Clear of the hover outline by a couple of pixels, and still inside the
       lane: a bar that is both pointed at and held must read as two marks,
       without either of them reaching into the lane above or below. */
    ribbon.selection.setAttribute("x", (bar.x - 3.5).toFixed(1));
    ribbon.selection.setAttribute("y", (bar.y - 3.5).toFixed(1));
    ribbon.selection.setAttribute("width", (bar.w + 7).toFixed(1));
    ribbon.selection.setAttribute("height", (bar.h + 7).toFixed(1));
  }

  /* What this panel plots, for the sequence under the pointer.
   *
   * The axis title already names the quantity and its unit, so the chip
   * restates neither: it shows the reading alone, in the same place on every
   * panel and every browser. Duration is the exception - the axis is in
   * seconds because that is what a log scale needs, but nobody reads a
   * sequence length in seconds.
   */
  function panelReading(item, panel) {
    if (panel.key === "duration") {
      return formatDuration(item.durationS);
    }
    return formatNumber(item[panel.field], panel.digits) +
      (panel.unit ? " " + panel.unit : "");
  }

  function tooltipLine(node, text) {
    var line = document.createElement("div");
    line.className = "tooltip__line";
    line.textContent = text;
    node.appendChild(line);
  }

  /* The chip's body, shared by the explorer and the ribbon so a sequence
   * reads the same whichever view the pointer is over. Only the headline and
   * any trailing lines differ. */
  function renderTooltipBody(node, item, headline, extraLines) {
    var product = productOf(item);
    node.textContent = "";

    var value = document.createElement("div");
    value.className = "tooltip__value";
    value.textContent = headline;
    node.appendChild(value);

    var row = document.createElement("div");
    row.className = "tooltip__row";
    /* The same key the legend, the filter chips and the table draw, so the
     * on-disk / occulted shape survives here too. */
    row.appendChild(productKey(product, "tooltip__key"));
    var name = document.createElement("span");
    name.textContent = product.label;
    row.appendChild(name);
    node.appendChild(row);

    var id = document.createElement("div");
    id.className = "tooltip__id";
    id.textContent = item.id;
    node.appendChild(id);

    /* Three lines and at most one more, the way Polar Vantage's tips read:
       the reading, the product, the identifier - whose token is the start
       time, so no separate date line is needed - and whatever single fact
       the view wants under them. A line a product cannot carry comes
       through empty and simply drops out. Everything else about a sequence
       is a click away in the dock and the record. */
    (extraLines || []).forEach(function (text) {
      if (text) {
        tooltipLine(node, text);
      }
    });
  }

  function showTooltip(item, entry, point) {
    var wrap = el.tooltip.parentNode;
    var wrapBox = wrap.getBoundingClientRect();
    var svgBox = entry.svg.getBoundingClientRect();
    var scaleX = svgBox.width / entry.width;
    var scaleY = svgBox.height / entry.height;

    renderTooltipBody(el.tooltip, item, panelReading(item, entry.panel));

    placeTooltip(
      el.tooltip,
      wrapBox,
      svgBox.left - wrapBox.left + point.x * scaleX,
      svgBox.top - wrapBox.top + point.y * scaleY
    );
  }

  /* Put the chip above the mark, kept inside the chart wrapper.
   *
   * The stylesheet owns the offsets; the only thing that has to be decided
   * here is what the CSS cannot see - how wide the chip turned out and how
   * much room is left. A sequence at either end of the mission would
   * otherwise have half its chip cut off by the panel edge, and one near the
   * top of a panel would have its chip clipped, so that one flips below.
   */
  /* The box that decides whether the chip can be seen, which is not always
   * the same element: the figure card clips (`overflow: hidden`), and with
   * the figure full screen the chart wrapper scrolls (`overflow: auto`) and
   * clips tighter still. Measuring against the card alone is what left a
   * full-screen chip showing only its last line, and measuring against the
   * window is what sliced its headline before that. Take every clipping
   * ancestor up to the card and keep the chip inside all of them.
   */
  function clipBounds(node) {
    var top = -Infinity;
    var bottom = Infinity;
    var el = node.parentNode;
    while (el && el.nodeType === 1) {
      if (window.getComputedStyle(el).overflow !== "visible") {
        var box = el.getBoundingClientRect();
        top = Math.max(top, box.top);
        bottom = Math.min(bottom, box.bottom);
      }
      if (el.classList.contains("card-block")) {
        break;
      }
      el = el.parentNode;
    }
    return { top: top, bottom: bottom };
  }

  /*
   * The chip is placed inside the boxes that clip it, so it is drawn whole
   * or not where it would be cut. Polar Vantage's canvas tip already works
   * this way, so both browsers behave alike.
   *
   * `x`/`y` are the mark, in wrapper coordinates; the clip bounds are in
   * viewport coordinates, so the wrapper's own offset converts between them.
   */
  function placeTooltip(node, wrapBox, x, y) {
    var clip = clipBounds(node);
    var width = node.offsetWidth;
    var height = node.offsetHeight;
    var edge = 6;
    var gap = 14;
    /* Beside the pointer, never centred on the mark. The ribbon's lanes are
       thin, so a chip sitting over the bar buries the lanes under it; put it
       to one side, and flip to the other when the figure's edge is near.
       Polar Vantage's canvas tip has always done this. */
    var left = x + gap;
    if (left + width > wrapBox.width - edge) {
      left = x - gap - width;
    }
    left = Math.max(edge, Math.min(left, wrapBox.width - width - edge));

    /* Both limits in wrapper coordinates: how far up and down the chip may
       reach before something cuts it off. */
    var ceiling = clip.top - wrapBox.top + edge;
    var floor = clip.bottom - wrapBox.top - edge - height;
    var above = y - gap - height;
    var below = y + gap + 2;
    var flip = above < ceiling && below <= floor;
    var top = flip ? below : above;

    /* A chip taller than the box that clips it cannot fit either way;
       sitting at the top edge shows its headline, which is the part that
       identifies it. */
    node.setAttribute("data-flip", flip ? "below" : "above");
    node.style.left = left + "px";
    node.style.top = Math.max(ceiling, Math.min(top, floor)) + "px";
    node.setAttribute("data-visible", "true");
  }

  function hideTooltip() {
    el.tooltip.setAttribute("data-visible", "false");
  }

  function hideRibbonTooltip() {
    el.ribbonTooltip.setAttribute("data-visible", "false");
  }

  var visibleIds = {};

  function updatePanels() {
    visibleIds = {};
    state.visible.forEach(function (item) {
      visibleIds[item.id] = true;
    });
    panelIndex.forEach(function (entry) {
      var buckets = {};
      var dim = [];
      entry.points.forEach(function (point) {
        if (visibleIds[point.item.id]) {
          var key = point.item.product;
          if (!buckets[key]) {
            buckets[key] = [];
          }
          buckets[key].push(point);
        } else {
          dim.push(point);
        }
      });
      entry.dimmed.setAttribute("d", dotsPathFrom(dim));
      Object.keys(entry.seriesPaths).forEach(function (key) {
        var path = entry.seriesPaths[key];
        path.setAttribute("d", dotsPathFrom(buckets[key] || []));
        path.setAttribute("stroke", productColour(productById[key]));
      });
    });
  }

  /* ------------------------------------------------------------- ribbon */

  /*
   * One lane per product, every sequence drawn at its true start and end.
   *
   * This is the view that only exists once every product shares an axis: it
   * answers what else was observing while a given sequence ran. It is built
   * exactly like the explorer panels and for the same reason - at this
   * catalogue size a node per sequence would be thousands of elements and a
   * full rebuild on every filter change, so each lane is three paths whose
   * `d` is swapped: the sequences passing the filters, the ones that are not,
   * and the short-exposure segments drawn inside the first.
   *
   * Nothing here is derived. The bars are the generated sequence intervals
   * and the inner segments are the companion table's recorded short-frame
   * window; this view measures neither.
   */
  var RIBBON_LEFT = 118;
  var RIBBON_RIGHT = PANEL_RIGHT;
  var RIBBON_TOP = 16;
  var RIBBON_LANE = 26;
  var RIBBON_AXIS = 22;
  var RIBBON_BAR = 18;
  /* The resting lane is a compact row in a page the reader scrolls through.
     Expanded, the ribbon is the only thing on the screen, so the lanes share
     out the height it was given instead of leaving most of the window
     blank; the bar keeps its share of the lane. */
  var ribbonLane = RIBBON_LANE;
  var ribbonBar = RIBBON_BAR;
  var RIBBON_MIN_BAR = 1.2;
  var SHORT_OVERLAY_TOP = 0.55;

  function measureRibbonRoom() {
    var host = el.ribbonHost;
    var section = host ? host.closest(".card-block") : null;
    if (!section || !section.classList.contains("card-block--expanded")) {
      return 0;
    }
    return Math.max(0, Math.round(host.parentNode.clientHeight));
  }

  function ribbonLaneFor(count) {
    var room = measureRibbonRoom();
    if (!room || !count) {
      return RIBBON_LANE;
    }
    return Math.max(
      RIBBON_LANE,
      (room - RIBBON_TOP - RIBBON_AXIS) / count
    );
  }

  var shortsInfo = payload.shorts || {};
  var shortsAvailable = shortsInfo.available === true;
  var ribbon = null;

  function rectPath(x, y, width, height) {
    return "M" + x.toFixed(1) + " " + y.toFixed(1) +
      "h" + width.toFixed(1) + "v" + height.toFixed(1) +
      "h" + (-width).toFixed(1) + "z";
  }

  function barsPathFrom(bars) {
    var parts = [];
    bars.forEach(function (bar) {
      parts.push(rectPath(bar.x, bar.y, bar.w, bar.h));
    });
    return parts.join("");
  }

  /* What the companion table says about this sequence, in one sentence.
   *
   * `unknown` and `none` are deliberately different sentences: the first
   * means the companion stage has not run, the second that it ran and found
   * nothing. This page must never report an absence nobody established. */
  function shortSummary(item) {
    if (isShort(item)) {
      return [mosaicText(item), "Image: " + imageryLabel(item)]
        .filter(Boolean).join(" · ");
    }
    var status = item.shortStatus || "unknown";
    if (status === "concurrent") {
      return "Short exposures: " + formatCount(item.shortFrames || 0) +
        " frames taken during this sequence";
    }
    if (status === "campaign") {
      return "Short exposures: none during this sequence, but its " +
        "observation produced some";
    }
    if (status === "none") {
      return "Short exposures: none for this observation";
    }
    if (status === "not_applicable") {
      return "Short exposures: this channel has no short-exposure product";
    }
    if (status === "unresolved") {
      return "Short exposures: not established for this sequence";
    }
    return "Short exposures: not generated";
  }

  function buildRibbon() {
    var host = el.ribbonHost;
    ribbon = null;
    if (!host) {
      return;
    }
    host.textContent = "";
    if (xDomain === null || !products.length) {
      return;
    }

    ribbonWidth = measureRibbonWidth();
    ribbonLane = ribbonLaneFor(products.length);
    ribbonBar = ribbonLane * (RIBBON_BAR / RIBBON_LANE);
    var plotLeft = RIBBON_LEFT;
    var plotRight = ribbonWidth - RIBBON_RIGHT;
    var laneTop = RIBBON_TOP;
    var height = laneTop + products.length * ribbonLane + RIBBON_AXIS;
    var plotBottom = laneTop + products.length * ribbonLane;

    var svg = svgNode("svg", {
      class: "chart ribbon",
      width: ribbonWidth,
      height: height,
      viewBox: "0 0 " + ribbonWidth + " " + height,
      role: "img",
      "aria-label": "Coverage ribbon: one lane per product over mission time",
      "aria-describedby": "ribbon-desc"
    });

    var years = svgNode("g", {});
    svg.appendChild(years);

    /* Zoomed in, a bar runs past the axis and into the lane labels, so the
       bars are drawn inside a clip and stop at the plot edge. */
    var defs = svgNode("defs", {});
    var clip = svgNode("clipPath", { id: "ribbon-clip" });
    clip.appendChild(svgNode("rect", {
      x: plotLeft,
      y: laneTop,
      width: plotRight - plotLeft,
      height: plotBottom - laneTop
    }));
    defs.appendChild(clip);
    svg.appendChild(defs);
    var plot = svgNode("g", { "clip-path": "url(#ribbon-clip)" });

    var lanes = products.map(function (product, index) {
      var laneY = laneTop + index * ribbonLane;
      var barY = laneY + (ribbonLane - ribbonBar) / 2;

      svg.appendChild(svgNode("line", {
        class: "lane-rule",
        x1: plotLeft,
        x2: plotRight,
        y1: laneY + ribbonLane,
        y2: laneY + ribbonLane
      }));
      var label = svgNode("text", {
        class: "lane-label",
        x: plotLeft - 8,
        y: laneY + ribbonLane / 2,
        "text-anchor": "end",
        "dominant-baseline": "middle"
      });
      label.textContent = product.label;
      svg.appendChild(label);

      /* Which lane a sequence is in, and how tall its bar is, never
       * changes; where it sits along the axis does, every time the window on
       * the mission moves. So the vertical geometry is fixed here and
       * `repaintRibbonTime` places the horizontal geometry — the same code
       * path for the first paint and for every zoom, so the two cannot
       * drift apart. */
      var items = sequences.filter(function (item) {
        return item.product === product.key && timeOf(item) !== null;
      }).map(function (item) {
        var entry = {
          item: item,
          x: 0,
          w: RIBBON_MIN_BAR,
          y: barY,
          h: ribbonBar,
          mid: 0
        };
        if (typeof item.shortT0 === "number" &&
            typeof item.shortT1 === "number") {
          entry.short = {
            x: 0,
            w: 1,
            y: barY + ribbonBar * SHORT_OVERLAY_TOP,
            h: ribbonBar * (1 - SHORT_OVERLAY_TOP)
          };
        }
        return entry;
      });

      var dim = svgNode("path", { class: "ribbon-bar--dim", d: "" });
      plot.appendChild(dim);
      var bar = svgNode("path", {
        class: "ribbon-bar",
        "data-product": product.key,
        d: ""
      });
      plot.appendChild(bar);
      var shortPath = svgNode("path", { class: "ribbon-short", d: "" });
      plot.appendChild(shortPath);

      return {
        product: product,
        y: laneY,
        items: items,
        dim: dim,
        bar: bar,
        shortPath: shortPath
      };
    });

    /* Appended after the lane rules and labels so the bars draw over their
       own rules, and clipped so a zoomed bar stops at the axis. */
    svg.appendChild(plot);

    var cursor = svgNode("rect", {
      class: "ribbon-cursor",
      x: -50,
      y: -50,
      width: 4,
      height: 4,
      visibility: "hidden"
    });
    /* The held sequence in its own lane, dashed and drawn clear of the
       hover outline so a bar that is both pointed at and held reads as two
       marks rather than one thick one. */
    var selection = svgNode("rect", {
      class: "ribbon-selection",
      x: -50,
      y: -50,
      width: 4,
      height: 4,
      visibility: "hidden"
    });
    plot.appendChild(selection);
    plot.appendChild(cursor);

    /* The same instant as the explorer's four rules; see `drawPanel`. */
    var timeRule = svgNode("line", {
      class: "time-cursor",
      x1: -50,
      x2: -50,
      y1: laneTop,
      y2: plotBottom,
      visibility: "hidden"
    });
    plot.appendChild(timeRule);

    var surface = svgNode("rect", {
      class: "hit-surface",
      x: plotLeft,
      y: laneTop,
      width: plotRight - plotLeft,
      height: plotBottom - laneTop,
      fill: "transparent"
    });
    svg.appendChild(surface);

    svg.appendChild(svgNode("line", {
      class: "axis-line",
      x1: plotLeft,
      x2: plotRight,
      y1: plotBottom,
      y2: plotBottom
    }));

    ribbon = {
      svg: svg,
      width: ribbonWidth,
      height: height,
      laneTop: laneTop,
      lane: ribbonLane,
      lanes: lanes,
      cursor: cursor,
      selection: selection,
      timeRule: timeRule,
      plotLeft: plotLeft,
      plotRight: plotRight,
      plotBottom: plotBottom,
      years: years
    };
    repaintRibbonTime();
    attachTimeZoom(ribbon, surface, "ribbon", function (event) {
      return ribbonHit(event);
    });

    surface.addEventListener("pointermove", function (event) {
      var found = timeDragging ? null : ribbonHit(event);
      if (found) {
        setCursor(found.item.id);
        showRibbonTooltip(found);
      } else {
        setCursor(null);
        hideRibbonTooltip();
      }
      trackTimeCursor(ribbon, event);
    });
    surface.addEventListener("pointerleave", function () {
      setCursor(null);
      hideRibbonTooltip();
    });
    surface.addEventListener("click", function (event) {
      if (panSuppressesClick) {
        panSuppressesClick = false;
        return;
      }
      var found = ribbonHit(event);
      if (found) {
        openDetail(found.item.id);
      }
    });

    host.appendChild(svg);
    if (el.ribbonKey) {
      el.ribbonKey.setAttribute(
        "data-available",
        shortsAvailable ? "true" : "false"
      );
    }
    if (el.ribbonNote) {
      el.ribbonNote.hidden = shortsAvailable;
      el.ribbonNote.textContent = shortsAvailable
        ? ""
        : "The short-exposure companion table has not been generated, so " +
          "no sequence is marked. Run EUI_ShortExposureCompanions.py and " +
          "rebuild this page to fill the ribbon in.";
    }
    updateRibbon();
    paintTimeCursor();
    paintSelection();
  }

  /* Where every bar sits along the time axis, and the axis ticks under
   * them. Vertical geometry and lane membership are untouched: this pass
   * only answers where the current window on the mission puts each bar. */
  function repaintRibbonTime() {
    if (!ribbon) {
      return;
    }
    var scale = makeXScale(ribbon.plotLeft, ribbon.plotRight);
    var domain = viewDomain();
    ribbon.lanes.forEach(function (lane) {
      lane.items.forEach(function (entry) {
        var item = entry.item;
        var x0 = scale(timeOf(item));
        var x1 = typeof item.t1 === "number" ? scale(item.t1) : x0;
        entry.x = x0;
        entry.w = Math.max(x1 - x0, RIBBON_MIN_BAR);
        entry.mid = x0 + entry.w / 2;
        if (entry.short) {
          entry.short.x = Math.max(scale(item.shortT0), x0);
          entry.short.w = Math.max(
            Math.min(scale(item.shortT1), x0 + entry.w) - entry.short.x,
            1
          );
        }
      });
    });
    ribbon.years.textContent = "";
    if (!domain) {
      return;
    }
    timeTicks(domain.min, domain.max).forEach(function (tick) {
      var x = scale(tick.t);
      ribbon.years.appendChild(svgNode("line", {
        class: "grid-line",
        x1: x,
        x2: x,
        y1: ribbon.laneTop,
        y2: ribbon.plotBottom
      }));
      var label = svgNode("text", {
        class: "tick-label",
        x: x,
        y: ribbon.plotBottom + 17,
        "text-anchor": "middle"
      });
      label.textContent = tick.label;
      ribbon.years.appendChild(label);
    });
  }

  /* The bar under the pointer: the lane comes from y, and within it the
   * nearest visible bar whose span contains x. Bars can be a fraction of a
   * pixel wide at this scale, so the span is padded before it is tested. */
  function ribbonHit(event) {
    if (!ribbon) {
      return null;
    }
    var rect = ribbon.svg.getBoundingClientRect();
    if (!rect.width || !rect.height) {
      return null;
    }
    var x = (event.clientX - rect.left) / rect.width * ribbon.width;
    var y = (event.clientY - rect.top) / rect.height * ribbon.height;
    var index = Math.floor((y - ribbon.laneTop) / ribbon.lane);
    if (index < 0 || index >= ribbon.lanes.length) {
      return null;
    }
    var lane = ribbon.lanes[index];
    var best = null;
    var bestDistance = Infinity;
    for (var k = 0; k < lane.items.length; k += 1) {
      var entry = lane.items[k];
      if (!visibleIds[entry.item.id]) {
        continue;
      }
      if (x < entry.x - 2 || x > entry.x + entry.w + 2) {
        continue;
      }
      var distance = Math.abs(entry.mid - x);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = entry;
      }
    }
    return best;
  }

  /* Where the spacecraft was, in the words Polar Vantage uses for it.
     Dropped rather than dashed out when the geometry file has no sample for
     a sequence, because a chip is not the place to report a gap. */
  function ribbonGeometry(item) {
    if (!isFinite(item.hgltDeg) || !isFinite(item.distanceAu)) {
      return "";
    }
    return "B0 " + formatSignedNumber(item.hgltDeg, 1) + "° · " +
      formatNumber(item.distanceAu, 2) + " AU";
  }

  function showRibbonTooltip(entry) {
    var wrap = el.ribbonTooltip.parentNode;
    var wrapBox = wrap.getBoundingClientRect();
    var svgBox = ribbon.svg.getBoundingClientRect();
    var scaleX = svgBox.width / ribbon.width;
    var scaleY = svgBox.height / ribbon.height;

    /* The ribbon plots time, so the span is the reading, and the geometry
       line is the one Polar Vantage's ribbon tip ends with - a reader moving
       between the two pages meets the same four lines in the same order. */
    renderTooltipBody(
      el.ribbonTooltip,
      entry.item,
      (entry.item.frames === undefined
        ? "-"
        : formatCount(entry.item.frames)) +
        " frames · " + formatDuration(entry.item.durationS),
      [ribbonGeometry(entry.item)]
    );

    placeTooltip(
      el.ribbonTooltip,
      wrapBox,
      svgBox.left - wrapBox.left + entry.mid * scaleX,
      svgBox.top - wrapBox.top + entry.y * scaleY
    );
  }

  function updateRibbon() {
    if (!ribbon) {
      return;
    }
    ribbon.lanes.forEach(function (lane) {
      var visible = [];
      var dimmed = [];
      var shorts = [];
      lane.items.forEach(function (entry) {
        if (visibleIds[entry.item.id]) {
          visible.push(entry);
          if (entry.short) {
            shorts.push(entry.short);
          }
        } else {
          dimmed.push(entry);
        }
      });
      lane.dim.setAttribute("d", barsPathFrom(dimmed));
      lane.bar.setAttribute("d", barsPathFrom(visible));
      lane.bar.setAttribute("fill", productColour(lane.product));
      lane.shortPath.setAttribute("d", barsPathFrom(shorts));
    });
  }

  /* -------------------------------------------------------- time cursor */

  /*
   * One instant, marked in every figure at once.
   *
   * The explorer and the ribbon already share a time axis; this is what makes
   * that sharing readable. A rule at the time under the pointer is drawn in
   * all four panels and across every ribbon lane, so the ribbon's own
   * question - what else was observing while this ran - is answered against
   * the explorer's quantities at the same instant, and the reader never has
   * to line two figures up by eye.
   *
   * Nothing here is derived. The counts are the generated sequence intervals
   * tested against the cursor, and the orbit reading is the daily geometry
   * sample nearest to it, reported with its own date rather than interpolated
   * onto an instant the geometry file does not carry.
   */
  var timeCursor = { t: null, held: false };

  /* The rule is one pixel wide, so what it covers is a span of time, not an
   * instant: across the whole mission that pixel is the better part of a day,
   * across a week it is minutes. The readout states the span it counted over
   * rather than implying an exactness the axis at this zoom cannot carry. */
  function cursorTolerance() {
    var domain = viewDomain();
    /* The expanded figure is the one on the screen and the one whose axis the
       reader is placing the cursor on, and it is wider than the other, so its
       pixel is the span to report. */
    var pixels = 0;
    if (expandedFigure === "ribbon" && ribbon) {
      pixels = ribbon.plotRight - ribbon.plotLeft;
    } else if (panelIndex.length) {
      pixels = panelIndex[0].plotRight - panelIndex[0].plotLeft;
    } else if (ribbon) {
      pixels = ribbon.plotRight - ribbon.plotLeft;
    }
    if (!domain || pixels <= 0) {
      return 0;
    }
    return (domain.max - domain.min) / pixels / 2;
  }

  /* The instant under the pointer, in the figure it is over. Outside the plot
   * there is no time to report, so the cursor is dropped rather than clamped
   * to an edge it was never placed at. */
  function cursorTimeAt(host, event) {
    var domain = viewDomain();
    var rect = host.svg.getBoundingClientRect();
    var span = host.plotRight - host.plotLeft;
    if (!domain || !rect.width || span <= 0) {
      return null;
    }
    var x = (event.clientX - rect.left) / rect.width * host.width;
    if (x < host.plotLeft || x > host.plotRight) {
      return null;
    }
    return domain.min + ((x - host.plotLeft) / span) * (domain.max - domain.min);
  }

  /* Whether the cursor's instant is inside the window currently on the axis.
   * Panning can carry it off the edge; the rule then has nowhere to be drawn
   * and the readout says as much rather than reporting an instant the reader
   * cannot see. */
  function cursorInView() {
    var domain = viewDomain();
    return domain !== null && timeCursor.t !== null &&
      timeCursor.t >= domain.min && timeCursor.t <= domain.max;
  }

  /* Where the cursor sits across the visible window, for zooming about it. */
  function cursorFraction() {
    var domain = viewDomain();
    if (!cursorInView() || domain.max === domain.min) {
      return 0.5;
    }
    return (timeCursor.t - domain.min) / (domain.max - domain.min);
  }

  function setTimeCursor(t) {
    timeCursor.t = typeof t === "number" && isFinite(t) ? t : null;
    paintTimeCursor();
    updateCursorReadout();
  }

  /* The cursor outlives the pointer leaving the plot. One that vanished on
   * the way out could never be carried to the table, to a filter, or even to
   * the Hold control beside the figure, which is the first thing a reader
   * reaches for once they have found the instant they wanted. Held, a later
   * pointer move no longer takes it over, so a bar can be hovered and read
   * without dragging the cursor off the instant under examination. A drag is
   * a pan, and must never drag the cursor along with it. */
  function trackTimeCursor(host, event) {
    if (timeCursor.held || timeDragging) {
      return;
    }
    setTimeCursor(cursorTimeAt(host, event));
  }

  function setCursorHold(held) {
    timeCursor.held = Boolean(held);
    Array.prototype.forEach.call(
      document.querySelectorAll("[data-cursor-hold]"),
      function (button) {
        button.setAttribute("aria-pressed", timeCursor.held ? "true" : "false");
        button.textContent = timeCursor.held ? "Held" : "Hold";
      }
    );
    updateCursorReadout();
  }

  function placeCursorRule(node, x, top, bottom) {
    if (!node) {
      return;
    }
    if (x === null) {
      node.setAttribute("visibility", "hidden");
      return;
    }
    node.setAttribute("visibility", "visible");
    node.setAttribute("x1", x.toFixed(1));
    node.setAttribute("x2", x.toFixed(1));
    node.setAttribute("y1", top);
    node.setAttribute("y2", bottom);
  }

  /* Every rule from the one cursor time, through each figure's own scale:
   * the explorer and the ribbon have different plot margins, so the same
   * instant is a different pixel in each, and only the time is shared. */
  function paintTimeCursor() {
    var t = timeCursor.t;
    var inView = cursorInView();
    panelIndex.forEach(function (entry) {
      placeCursorRule(
        entry.timeRule,
        inView ? makeXScale(entry.plotLeft, entry.plotRight)(t) : null,
        entry.plotTop,
        entry.plotBottom
      );
    });
    if (ribbon) {
      placeCursorRule(
        ribbon.timeRule,
        inView ? makeXScale(ribbon.plotLeft, ribbon.plotRight)(t) : null,
        ribbon.laneTop,
        ribbon.plotBottom
      );
    }
  }

  /* How many sequences the cursor column covers, per product. A sequence is
   * counted when its own generated interval overlaps that column; nothing is
   * rounded to a day or snapped to a start time. Only sequences passing the
   * current filters are counted, so the readout and the coloured bars under
   * it are always the same population. */
  function cursorCounts(t, tolerance) {
    var low = t - tolerance;
    var high = t + tolerance;
    var counts = {};
    var total = 0;
    state.visible.forEach(function (item) {
      var t0 = timeOf(item);
      if (t0 === null) {
        return;
      }
      var t1 = typeof item.t1 === "number" ? item.t1 : t0;
      if (t1 < low || t0 > high) {
        return;
      }
      counts[item.product] = (counts[item.product] || 0) + 1;
      total += 1;
    });
    return { counts: counts, total: total };
  }

  /* The daily geometry sample nearest the cursor, or null when the geometry
   * file was not available to the build. Reported with its own date, because
   * it is a sample of a daily table and not a reading at the cursor. */
  function trackSampleAt(t) {
    var times = trackGeometry.t;
    if (!times || !times.length) {
      return null;
    }
    var best = -1;
    var bestGap = Infinity;
    for (var k = 0; k < times.length; k += 1) {
      var gap = Math.abs(times[k] - t);
      if (gap < bestGap) {
        bestGap = gap;
        best = k;
      }
    }
    if (best < 0) {
      return null;
    }
    return { index: best, t: times[best] };
  }

  function cursorRows() {
    if (timeCursor.t === null) {
      return null;
    }
    var tolerance = cursorTolerance();
    var found = cursorCounts(timeCursor.t, tolerance);
    var rows = [
      {
        label: cursorInView() ? "Cursor" : "Cursor (outside the zoom)",
        value: formatStamp(timeCursor.t)
      },
      {
        label: "Observing ±" + formatDuration(tolerance / 1000),
        value: formatCount(found.total)
      }
    ];
    products.forEach(function (product) {
      if (found.counts[product.key]) {
        rows.push({
          label: product.label,
          value: formatCount(found.counts[product.key]),
          colour: productColour(product)
        });
      }
    });
    var sample = trackSampleAt(timeCursor.t);
    if (sample) {
      rows.push({
        label: "Track " + formatStamp(sample.t).slice(0, 10),
        value: formatNumber(trackGeometry.distanceAu[sample.index], 3) +
          " AU · B0 " +
          formatSignedNumber(trackGeometry.b0Deg[sample.index], 2) + "°"
      });
    }
    return rows;
  }

  /* Written into every readout, addressed by attribute the way the zoom
   * chrome is: expanding one figure hides the other, so each carries its own
   * copy of the one cursor rather than the reader losing it full screen. */
  function updateCursorReadout() {
    var rows = cursorRows();
    Array.prototype.forEach.call(
      document.querySelectorAll("[data-cursor-readout]"),
      function (node) {
        node.textContent = "";
        if (!rows) {
          var idle = document.createElement("div");
          idle.className = "cursor-readout__idle";
          idle.textContent = "Move the pointer across either figure to place " +
            "the time cursor; both draw it.";
          node.appendChild(idle);
          return;
        }
        rows.forEach(function (row) {
          var line = document.createElement("div");
          if (row.colour) {
            var swatch = document.createElement("span");
            swatch.className = "cursor-readout__swatch";
            swatch.style.background = row.colour;
            line.appendChild(swatch);
          }
          line.appendChild(document.createTextNode(row.label));
          line.appendChild(document.createElement("b")).textContent = row.value;
          node.appendChild(line);
        });
      }
    );
  }

  /* ------------------------------------------------------------ filters */

  function matchesSearch(item, needle) {
    if (!needle) {
      return true;
    }
    var haystack = [
      item.id,
      item.dataname,
      item.soop,
      item.obsMode,
      item.start,
      productOf(item).label
    ].join(" ").toLowerCase();
    return haystack.indexOf(needle) !== -1;
  }

  function compareText(a, b) {
    return String(a || "").localeCompare(String(b || ""));
  }

  function numeric(value, fallback) {
    return typeof value === "number" && isFinite(value) ? value : fallback;
  }

  var comparators = {
    "start-desc": function (a, b) {
      return numeric(timeOf(b), 0) - numeric(timeOf(a), 0);
    },
    "start-asc": function (a, b) {
      return numeric(timeOf(a), 0) - numeric(timeOf(b), 0);
    },
    "duration-desc": function (a, b) {
      return numeric(b.durationS, -1) - numeric(a.durationS, -1);
    },
    "duration-asc": function (a, b) {
      return numeric(a.durationS, Infinity) - numeric(b.durationS, Infinity);
    },
    "frames-desc": function (a, b) {
      return numeric(b.frames, -1) - numeric(a.frames, -1);
    },
    "cadence-asc": function (a, b) {
      return numeric(a.cadenceS, Infinity) - numeric(b.cadenceS, Infinity);
    },
    "distance-asc": function (a, b) {
      return numeric(a.distanceAu, Infinity) - numeric(b.distanceAu, Infinity);
    },
    "latitude-desc": function (a, b) {
      return Math.abs(numeric(b.hgltDeg, 0)) - Math.abs(numeric(a.hgltDeg, 0));
    },
    "exposure-desc": function (a, b) {
      return numeric(b.xposureS, -1) - numeric(a.xposureS, -1);
    },
    "margin-desc": function (a, b) {
      return numeric(b.polarMarginFraction, -Infinity) -
        numeric(a.polarMarginFraction, -Infinity);
    }
  };

  function anyProductSelected() {
    return products.some(function (product) {
      return state.products[product.key];
    });
  }

  function applyFilters(keepPage) {
    var needle = state.search.trim().toLowerCase();
    var everyProduct = !anyProductSelected();
    /* Short mode opens on complete images, a filter the reader did not
       choose. So it is applied last, and whatever it alone hides is counted:
       a search for a sparse observation must say it is hidden, not that
       nothing matches. */
    var hiddenByFrames = 0;
    var visible = sequences.filter(function (item) {
      var product = productOf(item);
      if (state.population === "polar" && !item.polar) {
        return false;
      }
      if (!everyProduct && !state.products[item.product]) {
        return false;
      }
      if (state.year !== "all" &&
          String(sequenceYear(item)) !== state.year) {
        return false;
      }
      if (state.obsMode !== "all" && (item.obsMode || "") !== state.obsMode) {
        return false;
      }
      if (state.dataname !== "all" &&
          (item.dataname || "") !== state.dataname) {
        return false;
      }
      if (state.pole !== "all" && item.polarDirection !== state.pole) {
        return false;
      }
      if (!matchesSearch(item, needle)) {
        return false;
      }
      if (isShort(item) && state.frames !== "all" &&
          item.imagery !== state.frames) {
        hiddenByFrames += 1;
        return false;
      }
      return true;
    });
    visible.sort(comparators[state.sort] || comparators["start-desc"]);
    state.visible = visible;
    state.hiddenByFrames = hiddenByFrames;
    if (!keepPage) {
      state.page = 0;
    }
    render();
    updatePanels();
    updateRibbon();
    /* The readout counts what passed the filters, so it is answered again
       whenever they change. */
    updateCursorReadout();
  }

  /* ------------------------------------------------------------- render */

  function pageCount() {
    return Math.max(1, Math.ceil(state.visible.length / PAGE_SIZE));
  }

  function currentPageItems() {
    var start = state.page * PAGE_SIZE;
    return state.visible.slice(start, start + PAGE_SIZE);
  }

  function productKey(product, className) {
    var span = document.createElement("span");
    var shape = product.shape === "square"
      ? "square"
      : product.shape === "triangle" ? "triangle" : "circle";
    span.className = className + " " + className + "--" + shape;
    var colour = productColour(product);
    if (shape === "triangle") {
      span.style.borderBottomColor = colour;
    } else {
      span.style.background = colour;
    }
    return span;
  }

  function fillRow(item) {
    var fragment = el.rowTemplate.content.cloneNode(true);
    var row = fragment.querySelector("tr");
    var product = productOf(item);
    row.setAttribute("data-id", item.id);

    var productCell = row.querySelector(".row-product");
    productCell.appendChild(productKey(product, "row-product__key"));
    productCell.appendChild(document.createTextNode(product.label));

    row.querySelector(".row-start").textContent = formatDateTime(item.start);
    row.querySelector(".row-duration").textContent =
      formatDuration(item.durationS);
    row.querySelector(".row-frames").textContent =
      item.frames === undefined ? "-" : formatCount(item.frames);
    row.querySelector(".row-cadence").textContent =
      formatNumber(item.cadenceS, 1);
    row.querySelector(".row-exposure").textContent =
      formatNumber(item.xposureS, 2);
    row.querySelector(".row-distance").textContent =
      formatNumber(item.distanceAu, 4);
    row.querySelector(".row-latitude").textContent =
      formatSignedNumber(item.hgltDeg, 2);
    row.querySelector(".row-mode").textContent = item.obsMode || "-";
    row.querySelector(".row-soop").textContent =
      item.soop && item.soop !== "none" ? item.soop : "-";

    var jhv = row.querySelector(".row-jhv");
    if (stateAvailable(item)) {
      jhv.textContent = jhvActionLabel(true);
      jhv.addEventListener("click", function () {
        openInJHelioviewer(item);
      });
    } else {
      jhv.textContent = "No state";
      jhv.disabled = true;
      jhv.title = unsupportedReason(item);
    }
    row.querySelector(".row-details").addEventListener("click", function () {
      openDetail(item.id);
    });
    /* Clicking the row itself holds the sequence in the dock without opening
       anything over the page; its two buttons keep their own jobs. */
    row.addEventListener("click", function (event) {
      if (event.target.closest("button, a")) {
        return;
      }
      setSelection(item.id);
    });
    return fragment;
  }

  function fillCard(item) {
    var fragment = el.cardTemplate.content.cloneNode(true);
    var card = fragment.querySelector(".card");
    var product = productOf(item);
    card.setAttribute("data-id", item.id);

    var media = card.querySelector(".card__media");
    var image = media.querySelector("img");
    if (item.thumb) {
      image.src = item.thumb;
      image.alt = "First frame of " + item.id;
    } else {
      media.classList.add("card__media--empty");
      image.removeAttribute("src");
      image.alt = "";
      media.querySelector(".card__placeholder").textContent =
        imageryNote(item);
    }
    var flag = media.querySelector(".card__flag");
    var flags = !isShort(item) ? [] : [
      item.mosaicPointings ? "Mosaic" : "",
      item.imagery === "complete" ? "" : imageryLabel(item)
    ].filter(Boolean);
    if (flags.length) {
      flag.hidden = false;
      flag.textContent = flags.join(" · ");
    }
    media.addEventListener("click", function () {
      openDetail(item.id);
    });

    var badge = media.querySelector(".badge");
    /* Built by the same call as the chips, the table, the dock and the
       tooltip. The card used to colour the template's span and leave its
       shape alone, so every product wore a square and the shape channel said
       nothing here. */
    badge.replaceChild(
      productKey(product, "badge__key"),
      badge.querySelector(".badge__key")
    );
    badge.querySelector(".badge__text").textContent = product.label;
    if (product.scope === "occulter") {
      badge.classList.add("badge--occulter");
    }

    card.querySelector(".card__title").textContent = item.id;
    card.querySelector(".card__meta").textContent =
      formatDateTime(item.start) + " UTC";
    card.querySelector(".card__duration").textContent =
      formatDuration(item.durationS);
    card.querySelector(".card__frames").textContent =
      item.frames === undefined ? "-" : formatCount(item.frames);
    card.querySelector(".card__distance").textContent =
      formatNumber(item.distanceAu, 3) + " AU";
    card.querySelector(".card__b0").textContent =
      formatSignedNumber(item.hgltDeg, 2) + "°";
    card.querySelector(".card__soop").textContent =
      item.soop && item.soop !== "none" ? item.soop : item.obsMode || "";

    var jhv = card.querySelector(".card__jhv");
    if (stateAvailable(item)) {
      jhv.textContent = jhvActionLabel(false);
      jhv.addEventListener("click", function () {
        openInJHelioviewer(item);
      });
    } else {
      jhv.textContent = "No state";
      jhv.disabled = true;
      jhv.title = unsupportedReason(item);
    }
    card.querySelector(".card__details").addEventListener("click", function () {
      openDetail(item.id);
    });
    /* As for a table row. The preview is a button, so it keeps opening the
       record rather than only holding the sequence. */
    card.addEventListener("click", function (event) {
      if (event.target.closest("button, a")) {
        return;
      }
      setSelection(item.id);
    });
    return fragment;
  }

  function render() {
    var items = currentPageItems();
    var total = state.visible.length;

    el.tableBody.textContent = "";
    el.grid.textContent = "";
    if (state.view === "cards") {
      var cards = document.createDocumentFragment();
      items.forEach(function (item) {
        cards.appendChild(fillCard(item));
      });
      el.grid.appendChild(cards);
    } else {
      var rows = document.createDocumentFragment();
      items.forEach(function (item) {
        rows.appendChild(fillRow(item));
      });
      el.tableBody.appendChild(rows);
    }

    el.grid.hidden = state.view !== "cards";
    el.tableWrap.hidden = state.view === "cards";
    el.empty.hidden = total !== 0;
    el.pager.hidden = total <= PAGE_SIZE;

    var first = total === 0 ? 0 : state.page * PAGE_SIZE + 1;
    var last = Math.min(total, (state.page + 1) * PAGE_SIZE);
    el.count.textContent = total === 0
      ? "No sequences match"
      : "Showing " + formatCount(first) + "–" + formatCount(last) +
        " of " + formatCount(total) + " sequences" +
        (total === sequences.length
          ? ""
          : " (of " + formatCount(sequences.length) + ")");
    /* The Image default is a filter the reader did not choose. What it
       alone hides is offered back where it would otherwise mislead: a
       search that finds nothing, or finds less than is there. */
    if (el.framesReveal) {
      var hidden = state.hiddenByFrames || 0;
      el.framesReveal.hidden = !hidden ||
        (!state.search.trim() && total !== 0);
      el.framesReveal.textContent = "Show " + formatCount(hidden) +
        " more with any image";
    }
    if (el.populationProvenance) {
      el.populationProvenance.textContent = state.population === "polar"
        ? "polar candidates — generated catalogue; no reclassification"
        : "all sequences — no selection";
    }
    el.pageStatus.textContent = "Page " + formatCount(state.page + 1) +
      " of " + formatCount(pageCount());
    el.pageFirst.disabled = state.page === 0;
    el.pagePrev.disabled = state.page === 0;
    el.pageNext.disabled = state.page >= pageCount() - 1;
    el.pageLast.disabled = state.page >= pageCount() - 1;
    markSelectedRows();
  }

  function goToPage(index) {
    var bounded = Math.max(0, Math.min(index, pageCount() - 1));
    if (bounded === state.page) {
      return;
    }
    state.page = bounded;
    render();
    if (el.pager && !el.pager.hidden) {
      document.getElementById("results").scrollIntoView({ block: "start" });
    }
  }

  /* ------------------------------------------------------------- detail */

  function keyValue(list, entries) {
    list.textContent = "";
    entries.forEach(function (entry) {
      if (entry[1] === null || entry[1] === undefined || entry[1] === "") {
        return;
      }
      var wrap = document.createElement("div");
      var term = document.createElement("dt");
      term.textContent = entry[0];
      var value = document.createElement("dd");
      if (entry[1] instanceof Node) {
        value.appendChild(entry[1]);
      } else {
        value.textContent = String(entry[1]);
      }
      wrap.appendChild(term);
      wrap.appendChild(value);
      list.appendChild(wrap);
    });
  }

  function browserPathFor(item) {
    return item.polar ? browsers.vantage || "" : "";
  }

  /* The polar note earns its place only where the classification could
     actually mislead. That the criterion is observing geometry rather than a
     quality score is already said once, in the help panel under Polar
     margin; repeating it on every record is clutter. An empty note is
     hidden, not left as a blank paragraph. */
  function setPolarNote(text) {
    el.detailPolarNote.textContent = text;
    el.detailPolarNote.hidden = !text;
  }

  function fillDetail(item) {
    var product = productOf(item);
    /* The readings are the one part of the record that scrolls, so they are
       the one part that can arrive already scrolled. Stepping to the next
       sequence with the arrows is a different record, not a continuation of
       this one, so it starts at the top. */
    if (el.detailReadings) {
      el.detailReadings.scrollTop = 0;
    }
    document.getElementById("detail-title").textContent = item.id;
    document.getElementById("detail-subtitle").textContent =
      product.longLabel + " · " + formatDateTime(item.start) + " UTC";

    var figure = el.detailImage.parentNode;
    if (item.preview) {
      el.detailImage.src = item.preview;
      el.detailImage.alt = "First L2 frame of " + item.id;
      figure.classList.remove("detail__figure--empty");
      /* A picture of the Sun needs no caption saying it is a picture of the
         Sun. What the frame is, and whether one exists at all, is in the
         record's own Provenance section. The caption is kept for what a
         reader cannot work out by looking: an empty frame, and a short
         observation's sparse frame, which looks like a dark Sun. */
      el.detailCaption.textContent = imageryNote(item);
      el.detailCaption.hidden = !el.detailCaption.textContent;
    } else {
      el.detailImage.removeAttribute("src");
      el.detailImage.alt = "";
      figure.classList.add("detail__figure--empty");
      el.detailCaption.hidden = false;
      el.detailCaption.textContent = imageryNote(item) ||
        "No preview has been rendered for this sequence. Previews are " +
        "produced by a separate stage from locally cached L2 frames.";
    }

    keyValue(document.getElementById("detail-timing"), [
      ["Start (UTC)", formatDateTime(item.start)],
      ["End (UTC)", formatDateTime(item.end)],
      ["Duration", formatDuration(item.durationS)],
      ["Frames", item.frames === undefined ? "-" : formatCount(item.frames)],
      ["Cadence", cadenceText(item)],
      ["Exposure", formatNumber(item.xposureS, 3) + " s"]
    ]);

    keyValue(document.getElementById("detail-geometry"), [
      ["Heliocentric distance", formatNumber(item.distanceAu, 4) + " AU"],
      ["Spacecraft latitude B0", formatSignedNumber(item.hgltDeg, 3) + "°"],
      ["Spacecraft longitude", formatSignedNumber(item.hglnDeg, 3) + "°"],
      ["Separation from Earth", formatNumber(item.earthAngleDeg, 2) + "°"],
      ["Carrington latitude", formatSignedNumber(item.crltDeg, 3) + "°"],
      ["Carrington longitude", formatNumber(item.crlnDeg, 3) + "°"],
      ["Pointing CRVAL1", formatNumber(item.crval1, 2) + "″"],
      ["Pointing CRVAL2", formatNumber(item.crval2, 2) + "″"]
    ]);

    el.detailPolarSection.hidden = !item.polar;
    if (item.polar) {
      var polarEntries;
      if (product.family === "hri") {
        polarEntries = [
          ["Direction", item.polarDirection],
          ["Polar margin", formatNumber(item.polarMargin, 2) + " " +
            item.polarMarginUnit],
          ["Polar score", formatNumber(item.polarScoreArcsec, 2) +
            " arcsec at 1 AU"],
          ["Absolute CRVAL2", formatNumber(item.absCrval2, 2) + "″"],
          ["Nominal half-FOV reach", formatNumber(item.halfFovArcsec, 0) +
            "″"],
          ["Criterion edge", formatNumber(item.criterionEdgeArcsec, 2) +
            "″"],
          ["Threshold", formatNumber(item.polarThresholdArcsec, 0) +
            " arcsec at 1 AU"],
          ["Classifier", item.polarClassifier]
        ];
        setPolarNote("");
      } else {
        polarEntries = [
          ["Direction", item.polarDirection],
          ["Polar margin", formatNumber(item.polarMargin, 3) + " " +
            item.polarMarginUnit],
          ["Latitude start / end", formatSignedNumber(item.latitudeStart, 3) +
            "° / " + formatSignedNumber(item.latitudeEnd, 3) + "°"],
          ["Latitude range", formatSignedNumber(item.latitudeMin, 3) +
            "° to " + formatSignedNumber(item.latitudeMax, 3) + "°"],
          ["Maximum |latitude|", formatNumber(item.maxAbsLatitude, 3) + "°"],
          ["Polar frames", item.polarFrames === undefined ? "" :
            formatCount(item.polarFrames) + " (" +
            formatNumber(100 * item.polarFraction, 1) + "%)"],
          ["Polar window", item.polarStart && item.polarEnd ?
            formatDateTime(item.polarStart) + " to " +
            formatDateTime(item.polarEnd) + " UTC" : ""],
          ["Polar intervals", item.polarIntervals],
          ["Complete", item.completePolar === undefined ? "" :
            item.completePolar ? "yes" : "no"],
          ["Crosses threshold", item.crossesPolarThreshold === undefined ? "" :
            item.crossesPolarThreshold ? "yes" : "no"],
          ["Per-product rank", item.candidateRank],
          ["Threshold", formatNumber(item.polarThresholdDeg, 2) + "°"],
          ["Classifier", item.polarClassifier],
          ["Scope", item.polarScope]
        ];
        setPolarNote(product.scope === "occulter"
          ? "Spacecraft latitude is observing geometry. For an occulter " +
            "product it does not establish on-disk polar coverage; the disk " +
            "is blocked and the observation targets the extended corona."
          : "");
      }
      keyValue(el.detailPolar, polarEntries);
    } else {
      el.detailPolar.textContent = "";
      setPolarNote("");
    }

    keyValue(document.getElementById("detail-instrument"), [
      ["Product", product.longLabel],
      ["Data name", item.dataname],
      ["Observing mode", item.obsMode],
      ["SOOP", item.soop && item.soop !== "none" ? item.soop : "none"],
      ["Filter", item.filter],
      ["Detector size", item.naxis1 && item.naxis2
        ? formatCount(item.naxis1) + " × " + formatCount(item.naxis2)
        : ""],
      ["Binning", item.nbin1 === undefined ? "" : String(item.nbin1)],
      ["Gain", item.gaincomb],
      // RECSTATE. The header's own comment is "recoding on or off": it is
      // the on-board intensity recoding, not a recorder.
      ["Recoding", item.recstate],
      ["Data range", item.datamin === undefined || item.datamax === undefined
        ? ""
        : formatNumber(item.datamin, 2) + " to " +
          formatNumber(item.datamax, 2)]
    ]);

    /* The two populations point at each other: a released sequence names
       the short observations taken alongside it, and a short observation
       names the sequences it overlaps. Both links come from the catalogue's
       own crosswalk. */
    /* What ran at the same time is stated with the buttons that use it, not
       at the foot of the provenance: a reader meets the relationship where
       "Open with short / normal exposures" is, rather than having to know
       already that it exists. */
    var partners = isShort(item) ? item.alongside : item.shortObservations;
    el.detailAlongside.textContent = "";
    el.detailAlongside.hidden = !partners;
    if (partners) {
      var label = document.createElement("span");
      label.className = "detail__alongside-label";
      label.textContent = isShort(item)
        ? "Taken alongside"
        : "Short exposures alongside";
      el.detailAlongside.appendChild(label);
      el.detailAlongside.appendChild(sequenceLinks(partners));
    }

    var shortRows = isShort(item)
      ? [
        ["Image", imageryLabel(item)],
        ["Mosaic", mosaicText(item) || "No"],
        ["Recoding floor", item.reclow === undefined ? "-" :
          formatCount(item.reclow)],
        ["Compression", item.compress]
      ]
      : [
        ["Short exposures", shortSummary(item).replace(
          /^Short exposures: /, ""
        )]
      ];
    keyValue(document.getElementById("detail-provenance"), [
      ["Source table", product.csv],
      ["Source row", item.sourceRow === undefined
        ? ""
        : String(item.sourceRow)]
    ].concat(shortRows, [
      ["JHelioviewer state", item.stateStatus === "available"
        ? "available" + (item.layerName ? " (" + item.layerName + ")" : "")
        : item.stateStatus || "unverified"],
      ["Interval mode", item.requestMode],
      ["Preview", item.previewStatus || "missing"]
    ]));

    var jhvButton = document.getElementById("detail-jhv");
    var download = document.getElementById("detail-download");
    if (stateAvailable(item)) {
      jhvButton.disabled = false;
      jhvButton.textContent = jhvActionLabel(false);
      jhvButton.title = "";
      download.hidden = false;
      download.href = item.state;
    } else {
      jhvButton.disabled = true;
      jhvButton.textContent = "No state available";
      jhvButton.title = unsupportedReason(item);
      download.hidden = true;
      download.removeAttribute("href");
    }

    el.detailPairJhv.hidden = !item.pairState;
    el.detailPairJhv.textContent = pairLabel(item);
    el.detailPairDownload.hidden = !item.pairState;
    if (item.pairState) {
      el.detailPairDownload.href = item.pairState;
    } else {
      el.detailPairDownload.removeAttribute("href");
    }

    el.detailPolarJhv.hidden = !item.polarState;
    el.detailPolarDownload.hidden = !item.polarState;
    if (item.polarState) {
      el.detailPolarDownload.href = item.polarState;
    } else {
      el.detailPolarDownload.removeAttribute("href");
    }

    el.detailContext.textContent = "";
    var showFsiContext = item.product === "hrieuv" && stateAvailable(item);
    el.detailContext.hidden = !showFsiContext;
    if (showFsiContext) {
      contextDatasets.forEach(function (dataset) {
        var button = document.createElement("button");
        button.type = "button";
        button.className = "btn btn--small";
        button.textContent = "Add " + dataset + " context";
        button.addEventListener("click", function () {
          addFsiContext(item, dataset);
        });
        el.detailContext.appendChild(button);
      });
    }

    var browserPath = browserPathFor(item);
    if (browserPath) {
      el.detailBrowser.hidden = false;
      el.detailBrowser.href = "../" + browserPath + "#" + item.id;
      el.detailBrowser.setAttribute("data-site-path", browserPath);
      el.detailBrowser.textContent = "Open in Polar Vantage";
      el.detailBrowser.title =
        "Opens the mission-geometry view for this published candidate.";
    } else {
      el.detailBrowser.hidden = true;
    }
  }

  function openDetail(id) {
    var item = byId[id];
    if (!item) {
      return;
    }
    state.activeId = id;
    /* Opening a record is also picking a sequence, so the dock keeps it
       once the dialog is closed. */
    setSelection(id);
    fillDetail(item);
    if (!el.detail.open) {
      el.detail.showModal();
    }
    if (window.history && window.history.replaceState) {
      window.history.replaceState(null, "", "#" + id);
    }
  }

  function stepDetail(offset) {
    if (!state.activeId) {
      return;
    }
    var index = -1;
    for (var i = 0; i < state.visible.length; i += 1) {
      if (state.visible[i].id === state.activeId) {
        index = i;
        break;
      }
    }
    if (index < 0) {
      return;
    }
    var next = index + offset;
    if (next < 0 || next >= state.visible.length) {
      return;
    }
    state.page = Math.floor(next / PAGE_SIZE);
    render();
    openDetail(state.visible[next].id);
  }

  function closeDetail() {
    if (el.detail.open) {
      el.detail.close();
    }
    state.activeId = null;
  }

  /* ---------------------------------------------------------------- dock */

  /*
   * The selection dock: one sequence held at the bottom of the window while
   * the catalogue above it goes on being searched, filtered, paged and
   * zoomed.
   *
   * It is not a smaller copy of the record dialog. The dialog is modal - it
   * covers the two figures, which are exactly what a reader wants to keep
   * looking at once a sequence is in hand - so the dock is what survives
   * closing it, and what a reader can reach a sequence through without
   * opening it at all. Holding a sequence is one call, `setSelection`, so
   * the dock, both figures and the catalogue row can never disagree about
   * which sequence that is.
   */

  /* The dock is fixed to the bottom of the window, so the page reserves
   * exactly the room it takes - none at all while nothing is held, and the
   * taller measurement once it has wrapped onto two rows on a narrow
   * window. */
  function syncDockSpace() {
    var space = el.dock.hidden ? 0 : el.dock.offsetHeight;
    document.documentElement.style.setProperty("--dock-space", space + "px");
  }

  /* What the dock states about the held sequence.
   *
   * The readings a reader compares one sequence with the next by, in the
   * units the table and the record already use. Nothing is derived here:
   * the polar row is the generated catalogue's own margin and is shown only
   * for a sequence the catalogue published, because All mode selects
   * nothing and has no margin to state.
   */
  function dockStatRows(item) {
    var rows = [
      ["Distance", formatNumber(item.distanceAu, 3) + " AU"],
      ["B0", formatSignedNumber(item.hgltDeg, 2) + "\u00b0"],
      ["Duration", formatDuration(item.durationS)],
      ["Frames", item.frames === undefined ? "-" : formatCount(item.frames)],
      ["Cadence", cadenceText(item)],
      ["Exposure", formatNumber(item.xposureS, 2) + " s"]
    ];
    if (isShort(item)) {
      rows.push(["Image", imageryLabel(item)]);
      if (item.mosaicPointings) {
        rows.push(["Mosaic", mosaicText(item)]);
      }
    }
    if (item.polar && item.polarMargin !== undefined) {
      rows.push([
        "Polar margin",
        formatNumber(item.polarMargin, 2) +
          (item.polarMarginUnit ? " " + item.polarMarginUnit : "")
      ]);
    }
    if (item.soop && item.soop !== "none") {
      rows.push(["SOOP", item.soop]);
    } else if (item.obsMode) {
      rows.push(["Mode", item.obsMode]);
    }
    return rows;
  }

  function updateDock() {
    var item = state.selectedId ? byId[state.selectedId] : null;
    if (!item) {
      el.dock.hidden = true;
      syncDockSpace();
      return;
    }
    var product = productOf(item);
    el.dock.hidden = false;

    el.dockProduct.textContent = "";
    el.dockProduct.appendChild(productKey(product, "dock__key"));
    el.dockProduct.appendChild(document.createTextNode(product.label));

    el.dockTitle.textContent = item.id;
    var meta = formatDateTime(item.start) + " \u2192 " +
      formatDateTime(item.end) + " UTC";
    if (item.polar && item.polarDirection) {
      meta += " \u00b7 " + item.polarDirection + "-pointing";
      if (item.candidateRank) {
        meta += " \u00b7 rank " + item.candidateRank;
      }
    }
    el.dockMeta.textContent = meta;

    keyValue(el.dockStats, dockStatRows(item));

    if (stateAvailable(item)) {
      el.dockJhv.disabled = false;
      el.dockJhv.textContent = jhvActionLabel(false);
      el.dockJhv.title = "";
    } else {
      el.dockJhv.disabled = true;
      el.dockJhv.textContent = "No state available";
      el.dockJhv.title = unsupportedReason(item);
    }
    el.dockPairJhv.hidden = !item.pairState;
    el.dockPairJhv.textContent = pairLabel(item);
    el.dockPolarJhv.hidden = !item.polarState;

    /* The same reciprocal link the record offers, on the same terms: only a
       published candidate has a place on the vantage page. */
    var browserPath = browserPathFor(item);
    el.dockBrowser.hidden = !browserPath;
    if (browserPath) {
      el.dockBrowser.href = "../" + browserPath + "#" + item.id;
      el.dockBrowser.setAttribute("data-site-path", browserPath);
    }

    /* Measured after the content is in place: the number of readings and the
       actions on offer both decide how many rows the dock wraps onto. */
    syncDockSpace();
  }

  /* The held sequence in the catalogue itself. The rows are rebuilt on every
   * render, so this is re-applied there rather than remembered on a node. */
  function markSelectedRows() {
    Array.prototype.forEach.call(
      document.querySelectorAll("[data-id]"),
      function (node) {
        if (state.selectedId &&
            node.getAttribute("data-id") === state.selectedId) {
          node.setAttribute("data-selected", "true");
        } else {
          node.removeAttribute("data-selected");
        }
      }
    );
  }

  /* Hold a sequence, or `null` to let go of the one being held. */
  function setSelection(id) {
    state.selectedId = id && byId[id] ? id : null;
    paintSelection();
    markSelectedRows();
    updateDock();
  }

  /* Letting go deliberately, from the dock or from the keyboard. The hash is
   * the deep link to the sequence being let go of, so it goes with it -
   * otherwise a reload would hand back what the reader just cleared. The
   * population stays: that is the view, not the selection. */
  function clearSelection() {
    setSelection(null);
    if (window.history && window.history.replaceState) {
      window.history.replaceState(
        null,
        "",
        window.location.pathname + window.location.search
      );
    }
  }

  /* -------------------------------------------------------------- setup */

  function uniqueSorted(values) {
    var seen = {};
    var out = [];
    values.forEach(function (value) {
      if (value === null || value === undefined || value === "") {
        return;
      }
      var text = String(value);
      if (!seen[text]) {
        seen[text] = true;
        out.push(text);
      }
    });
    out.sort();
    return out;
  }

  function fillSelect(select, values, allLabel) {
    select.textContent = "";
    var all = document.createElement("option");
    all.value = "all";
    all.textContent = allLabel;
    select.appendChild(all);
    values.forEach(function (value) {
      var option = document.createElement("option");
      option.value = value;
      option.textContent = value;
      select.appendChild(option);
    });
  }

  function buildFilters() {
    var years = uniqueSorted(sequences.map(sequenceYear)).reverse();
    fillSelect(el.year, years, "All years");
    fillSelect(
      el.obsMode,
      uniqueSorted(sequences.map(function (item) {
        return item.obsMode;
      })),
      "All modes"
    );
    fillSelect(
      el.dataname,
      uniqueSorted(sequences.map(function (item) {
        return item.dataname;
      })),
      "All data names"
    );

    productSets.forEach(buildProductSet);

    if (el.polarPopulation) {
      el.polarPopulation.disabled = !polarAvailable;
      if (!polarAvailable) {
        el.polarPopulation.title = payload.polar && payload.polar.reason
          ? payload.polar.reason
          : "Polar inventory has not been generated";
      }
    }

    syncFilterControls();
  }

  /* The product chips are the key *and* the filter, in all three places they
   * appear: under each figure and in the filter bar. They used to be a
   * read-only legend above the plots and a separate control below them, which
   * meant that the moment a reader zoomed into a crowded month - exactly when
   * isolating one product matters - the only control that could do it had
   * scrolled off. One builder, one state, three containers. */
  var productSets = [];

  function registerProductSets() {
    productSets = [
      el.productFilter,
      el.explorerProducts,
      el.ribbonProducts
    ].filter(Boolean);
  }

  function buildProductSet(container) {
    container.textContent = "";
    products.forEach(function (product) {
      var button = document.createElement("button");
      button.type = "button";
      button.className = "checkset__item";
      button.setAttribute("data-product", product.key);
      button.setAttribute("aria-pressed", "true");
      button.title = "Show only " + product.label +
        " · \u2318/ctrl-click to add it to the current selection";
      button.appendChild(productKey(product, "checkset__key"));
      button.appendChild(
        document.createTextNode(
          product.label + " (" + formatCount(product.count) + ")"
        )
      );
      button.addEventListener("click", function (event) {
        selectProduct(product.key, event.metaKey || event.ctrlKey ||
          event.shiftKey);
      });
      container.appendChild(button);
    });

    var reset = document.createElement("button");
    reset.type = "button";
    reset.className = "checkset__reset";
    reset.setAttribute("data-product-reset", "");
    reset.title = "Show every product again";
    reset.textContent = "Show all";
    reset.addEventListener("click", showAllProducts);
    container.appendChild(reset);
  }

  function buildProvenance() {
    var source = payload.source || {};
    if (el.provenanceSources) {
      el.provenanceSources.textContent = "";
      (source.tables || []).forEach(function (table) {
        var line = document.createElement("li");
        var name = document.createElement("code");
        name.textContent = table.csv;
        line.appendChild(name);
        line.appendChild(
          document.createTextNode(
            " · " + formatCount(table.rows) + " rows · " +
            String(table.sha256).slice(0, 12) + "…"
          )
        );
        el.provenanceSources.appendChild(line);
      });
    }
    var coverage = payload.coverage || {};
    if (el.statSpan && coverage.start && coverage.end) {
      el.statSpan.textContent = String(coverage.start).slice(0, 4) +
        "–" + String(coverage.end).slice(0, 4);
    }
  }

  function formatBytes(value) {
    var bytes = Number(value);
    if (!isFinite(bytes) || bytes <= 0) {
      return "";
    }
    var units = ["B", "kB", "MB", "GB"];
    var index = 0;
    while (bytes >= 1024 && index < units.length - 1) {
      bytes /= 1024;
      index += 1;
    }
    var rounded = bytes >= 10 || index === 0
      ? Math.round(bytes)
      : Math.round(bytes * 10) / 10;
    return rounded + " " + units[index];
  }

  /* The download area, drawn from what the bundle actually holds.
   *
   * The builder resolves every group against the files it copied, so a stage
   * that has not run drops its group rather than leaving a link to a file
   * that is not there. Each entry names its file, because the filename is
   * the identity a reader quotes back in a message to a colleague. */
  function buildDownloads() {
    if (!el.downloads) {
      return;
    }
    var groups = payload.downloads || [];
    el.downloads.textContent = "";
    groups.forEach(function (group) {
      var block = document.createElement("div");
      block.className = "downloads__group";

      var title = document.createElement("h3");
      title.className = "downloads__title";
      title.textContent = group.title;
      block.appendChild(title);

      if (group.note) {
        var note = document.createElement("p");
        note.className = "downloads__note";
        note.textContent = group.note;
        block.appendChild(note);
      }

      var list = document.createElement("ul");
      list.className = "downloads__list";
      (group.files || []).forEach(function (file) {
        var item = document.createElement("li");
        item.className = "downloads__item";

        var link = document.createElement("a");
        link.className = "downloads__label";
        link.href = "downloads/" + file.name;
        link.setAttribute("download", "");
        link.textContent = file.label;
        item.appendChild(link);

        var meta = document.createElement("span");
        meta.className = "downloads__meta";
        var name = document.createElement("span");
        name.className = "downloads__file";
        name.textContent = file.name;
        meta.appendChild(name);
        var size = formatBytes(file.bytes);
        if (size) {
          meta.appendChild(document.createTextNode(" · " + size));
        }
        item.appendChild(meta);

        if (file.note) {
          var itemNote = document.createElement("span");
          itemNote.className = "downloads__itemnote";
          itemNote.textContent = file.note;
          item.appendChild(itemNote);
        }

        list.appendChild(item);
      });
      block.appendChild(list);
      el.downloads.appendChild(block);
    });
    if (el.dataEmpty) {
      el.dataEmpty.hidden = groups.length > 0;
    }
  }

  /* The rendered mission figures, each preview linking its vector original -
   * the file a reader actually wants for a talk. An ungenerated
   * visualization stage leaves the payload empty and the block hidden; it is
   * never a missing image. */
  function buildFigureGallery() {
    if (!el.figureGallery || !el.figureGalleryGrid) {
      return;
    }
    var figures = payload.figures || [];
    el.figureGalleryGrid.textContent = "";
    if (!figures.length) {
      el.figureGallery.hidden = true;
      return;
    }
    /* Two populations, so two headings: the whole released inventory and the
       polar candidates drawn over it. A build that offers only one set names
       no group and gets no heading. */
    var group = null;
    figures.forEach(function (figure) {
      if (figure.group && figure.group !== group) {
        group = figure.group;
        var heading = document.createElement("p");
        heading.className = "figure-gallery__group";
        heading.textContent = group;
        el.figureGalleryGrid.appendChild(heading);
      }
      var item = document.createElement("figure");
      item.className = "figure-gallery__item";

      var link = document.createElement("a");
      link.href = figure.vector || figure.preview;
      link.setAttribute("target", "_blank");
      link.setAttribute("rel", "noreferrer noopener");
      var image = document.createElement("img");
      image.src = figure.preview;
      image.alt = figure.title;
      image.setAttribute("loading", "lazy");
      image.setAttribute("decoding", "async");
      link.appendChild(image);
      item.appendChild(link);

      var caption = document.createElement("figcaption");
      var title = document.createElement("strong");
      title.textContent = figure.title;
      caption.appendChild(title);
      if (figure.vector) {
        var vector = document.createElement("a");
        vector.href = figure.vector;
        vector.setAttribute("download", "");
        vector.textContent = "PDF";
        caption.appendChild(vector);
      }
      item.appendChild(caption);

      el.figureGalleryGrid.appendChild(item);
    });
    el.figureGallery.hidden = false;
  }

  function setSegmented(attribute, value) {
    document.querySelectorAll("[data-" + attribute + "]").forEach(
      function (button) {
        if (button.tagName !== "BUTTON") {
          return;
        }
        button.setAttribute(
          "aria-pressed",
          button.getAttribute("data-" + attribute) === value ? "true" : "false"
        );
      }
    );
  }

  /* Write the filter state back into the controls.
   *
   * `buildFilters` replaces the option lists and the product chips, which
   * resets every select to its first entry and every chip to pressed, while
   * `state` keeps the filters that are actually applied. Anything that
   * rebuilds the controls has to put the state back afterwards, or they
   * report a view the table is not showing.
   *
   * The option lists are derived from the embedded inventory, which never
   * changes, so a rebuilt select always still contains the current value.
   */
  function syncFilterControls() {
    el.search.value = state.search;
    el.year.value = state.year;
    el.pole.value = state.pole;
    el.obsMode.value = state.obsMode;
    el.dataname.value = state.dataname;
    el.sort.value = state.sort;
    if (el.frames) {
      el.frames.value = state.frames;
      /* Only the short track has an image class to filter on. */
      el.framesField.hidden = state.population !== "all" ||
        !state.products[SHORT_PRODUCT];
    }
    setSegmented("population", state.population);
    var everyProduct = products.every(function (product) {
      return state.products[product.key];
    });
    productSets.forEach(function (container) {
      container.querySelectorAll("[data-product]").forEach(function (button) {
        var key = button.getAttribute("data-product");
        button.setAttribute(
          "aria-pressed",
          state.products[key] ? "true" : "false"
        );
      });
      container.querySelectorAll("[data-product-reset]").forEach(
        function (button) {
          button.hidden = everyProduct;
        }
      );
    });
  }

  /* One click on a product chip means "show me this product", not "toggle a
   * sixth of the catalogue on or off". Six independent toggles made the
   * common case - look at HRI EUV alone - five clicks, and left the chips in
   * states nobody asked for. So a plain click isolates, and the additive
   * gesture people already use for multi-select (Cmd/Ctrl, or Shift) adds a
   * second product. Clicking the one product already isolated shows all six
   * again, so the chip is never a dead end; `Show all` is the same escape
   * stated outright, because a modifier key is not discoverable. */
  function selectProduct(key, additive) {
    if (additive) {
      var others = products.some(function (product) {
        return product.key !== key && state.products[product.key];
      });
      /* Never let the additive gesture empty the selection: with nothing
         else showing, removing the last product would leave a blank table
         with every chip unpressed and no obvious way back. */
      state.products[key] = others ? !state.products[key] : true;
    } else if (isOnly(key)) {
      products.forEach(function (product) {
        state.products[product.key] = true;
      });
    } else {
      products.forEach(function (product) {
        state.products[product.key] = product.key === key;
      });
    }
    syncFilterControls();
    applyFilters();
  }

  function isOnly(key) {
    return products.every(function (product) {
      return Boolean(state.products[product.key]) === (product.key === key);
    });
  }

  function showAllProducts() {
    products.forEach(function (product) {
      state.products[product.key] = true;
    });
    syncFilterControls();
    applyFilters();
  }

  /* The one route between All and Polar, for the buttons, Reset and a deep
   * link alike, so the query string and the controls always agree. */
  function setPopulation(population) {
    state.population = population;
    if (window.history && window.history.replaceState) {
      var query = population === "polar" ? "?population=polar" : "";
      window.history.replaceState(
        null,
        "",
        window.location.pathname + query + window.location.hash
      );
    }
    syncFilterControls();
  }

  function resetFilters() {
    state.search = "";
    state.year = "all";
    state.obsMode = "all";
    state.dataname = "all";
    state.pole = "all";
    state.frames = "all";
    state.sort = "start-desc";
    state.page = 0;
    products.forEach(function (product) {
      state.products[product.key] = true;
    });
    setPopulation("all");
    applyFilters();
  }

  function bindEvents() {
    var searchTimer = null;
    el.search.addEventListener("input", function (event) {
      var value = event.target.value;
      if (searchTimer) {
        window.clearTimeout(searchTimer);
      }
      searchTimer = window.setTimeout(function () {
        state.search = value;
        applyFilters();
      }, SEARCH_DEBOUNCE_MS);
    });

    document.querySelectorAll("[data-population]").forEach(function (button) {
      button.addEventListener("click", function () {
        var population = button.getAttribute("data-population");
        if (population === "polar" && !polarAvailable) {
          return;
        }
        setPopulation(population);
        applyFilters();
      });
    });

    document.querySelectorAll("[data-view]").forEach(function (button) {
      button.addEventListener("click", function () {
        state.view = button.getAttribute("data-view");
        setSegmented("view", state.view);
        render();
      });
    });

    [
      [el.year, "year"],
      [el.pole, "pole"],
      [el.obsMode, "obsMode"],
      [el.dataname, "dataname"],
      [el.frames, "frames"],
      [el.sort, "sort"]
    ].forEach(function (pair) {
      if (!pair[0]) {
        return;
      }
      pair[0].addEventListener("change", function (event) {
        state[pair[1]] = event.target.value;
        applyFilters();
      });
    });

    if (el.productReset) {
      el.productReset.addEventListener("click", showAllProducts);
    }
    if (el.framesReveal) {
      el.framesReveal.addEventListener("click", function () {
        state.frames = "all";
        syncFilterControls();
        applyFilters(true);
      });
    }
    el.reset.addEventListener("click", resetFilters);
    el.pageFirst.addEventListener("click", function () {
      goToPage(0);
    });
    el.pagePrev.addEventListener("click", function () {
      goToPage(state.page - 1);
    });
    el.pageNext.addEventListener("click", function () {
      goToPage(state.page + 1);
    });
    el.pageLast.addEventListener("click", function () {
      goToPage(pageCount() - 1);
    });

    el.helpToggle.addEventListener("click", function () {
      var open = el.helpPanel.hidden;
      el.helpPanel.hidden = !open;
      el.helpToggle.setAttribute("aria-expanded", open ? "true" : "false");
    });

    el.themeToggle.addEventListener("click", function () {
      applyTheme(currentTheme === "dark" ? "light" : "dark");
      updatePanels();
      updateRibbon();
      render();
      buildFilters();
      applyFilters(true);
    });

    document.getElementById("detail-close")
      .addEventListener("click", closeDetail);
    document.getElementById("detail-prev")
      .addEventListener("click", function () {
        stepDetail(-1);
      });
    document.getElementById("detail-next")
      .addEventListener("click", function () {
        stepDetail(1);
      });
    document.getElementById("detail-jhv")
      .addEventListener("click", function () {
        var item = byId[state.activeId];
        if (item) {
          openInJHelioviewer(item);
        }
      });
    el.detailPairJhv.addEventListener("click", function () {
      openPairInJHelioviewer(byId[state.activeId]);
    });
    el.detailPolarJhv.addEventListener("click", function () {
      var item = byId[state.activeId];
      if (item && item.polarState) {
        openStateInJHelioviewer(
          item,
          item.polarState,
          item.id + " polar window"
        );
      }
    });
    document.getElementById("detail-copy")
      .addEventListener("click", function () {
        var item = byId[state.activeId];
        if (!item) {
          return;
        }
        copyText(item.start + " / " + item.end, function () {
          toast("Interval copied to the clipboard.", "success");
        });
      });

    el.detail.addEventListener("close", function () {
      state.activeId = null;
    });

    el.dockJhv.addEventListener("click", function () {
      var item = byId[state.selectedId];
      if (item) {
        openInJHelioviewer(item);
      }
    });
    el.dockPairJhv.addEventListener("click", function () {
      openPairInJHelioviewer(byId[state.selectedId]);
    });
    el.dockPolarJhv.addEventListener("click", function () {
      var item = byId[state.selectedId];
      if (item && item.polarState) {
        openStateInJHelioviewer(
          item,
          item.polarState,
          item.id + " polar window"
        );
      }
    });
    el.dockRecord.addEventListener("click", function () {
      if (state.selectedId) {
        openDetail(state.selectedId);
      }
    });
    el.dockCopy.addEventListener("click", function () {
      var id = state.selectedId;
      if (!id) {
        return;
      }
      copyText(id, function () {
        toast("Sequence ID copied to the clipboard.", "success");
      });
    });
    el.dockClear.addEventListener("click", clearSelection);
    el.detail.addEventListener("click", function (event) {
      if (event.target === el.detail) {
        closeDetail();
      }
    });

    document.addEventListener("keydown", function (event) {
      if (!el.detail.open) {
        return;
      }
      if (event.key === "ArrowLeft") {
        stepDetail(-1);
      } else if (event.key === "ArrowRight") {
        stepDetail(1);
      }
    });

    if (el.copyServeCommand) {
      el.copyServeCommand.addEventListener("click", function () {
        copyText(el.serveCommand.textContent, function () {
          toast("Command copied to the clipboard.", "success");
        });
      });
    }

    Array.prototype.forEach.call(
      document.querySelectorAll("[data-expand]"),
      function (button) {
        button.addEventListener("click", function () {
          var key = button.getAttribute("data-expand");
          setExpandedFigure(expandedFigure === key ? null : key);
        });
      }
    );

    Array.prototype.forEach.call(
      document.querySelectorAll("[data-zoom-step]"),
      function (button) {
        button.addEventListener("click", function () {
          stepTimeZoom(
            button.getAttribute("data-zoom-step") === "out" ? 1 / 1.6 : 1.6
          );
        });
      }
    );

    Array.prototype.forEach.call(
      document.querySelectorAll("[data-zoom-reset]"),
      function (button) {
        button.addEventListener("click", function () {
          resetTimeZoom();
        });
      }
    );

    Array.prototype.forEach.call(
      document.querySelectorAll("[data-cursor-hold]"),
      function (button) {
        button.addEventListener("click", function () {
          setCursorHold(!timeCursor.held);
        });
      }
    );

    document.addEventListener("fullscreenchange", function () {
      if (!document.fullscreenElement && expandedFigure) {
        setExpandedFigure(null);
      }
    });

    document.addEventListener("keydown", function (event) {
      /* The dialog handles its own Escape; only when it is closed does the
         key belong to the page. Leaving full screen comes first, so one
         press never both shrinks the figure and lets go of the sequence
         being examined in it. */
      if (event.key !== "Escape" || el.detail.open) {
        return;
      }
      if (expandedFigure) {
        setExpandedFigure(null);
        return;
      }
      if (state.selectedId) {
        clearSelection();
      }
    });

    var resizeTimer = null;
    window.addEventListener("resize", function () {
      if (resizeTimer) {
        window.clearTimeout(resizeTimer);
      }
      resizeTimer = window.setTimeout(function () {
        hideTooltip();
        hideRibbonTooltip();
        refitFigures();
        syncDockSpace();
      }, 120);
    });

    window.addEventListener("hashchange", function () {
      openFromHash();
    });
  }

  function openFromHash() {
    var hash = window.location.hash.replace(/^#/, "");
    var item = byId[hash] || byLegacyId[hash];
    if (hash && item) {
      /* A link names one observation; the default view must not hide it. */
      if (isShort(item) && state.frames !== "all" &&
          item.imagery !== state.frames) {
        state.frames = "all";
        syncFilterControls();
        applyFilters();
      }
      if (!byId[hash] && window.history && window.history.replaceState) {
        window.history.replaceState(
          null,
          "",
          window.location.pathname + window.location.search + "#" + item.id
        );
      }
      openDetail(item.id);
    }
  }

  initTheme();
  initTransportNotice();
  registerProductSets();
  buildFilters();
  buildProvenance();
  buildDownloads();
  buildFigureGallery();
  bindEvents();
  buildPanels();
  buildRibbon();
  updateZoomChrome();
  setCursorHold(false);
  applyFilters();
  updateDock();
  openFromHash();

  if (connector) {
    /* pollHub reschedules itself; scheduleHubPoll owns the cadence. */
    pollHub();
    if (el.hub) {
      el.hub.addEventListener("click", function () {
        if (!hubAvailable) {
          recheckHub();
        }
      });
      el.hub.addEventListener("keydown", function (event) {
        if ((event.key === "Enter" || event.key === " ") && !hubAvailable) {
          event.preventDefault();
          recheckHub();
        }
      });
    }
  } else {
    setHubState(false);
  }
})();
