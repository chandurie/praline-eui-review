/*
 * Polar vantage page - page behaviour.
 *
 * The page is static: every candidate, the orbit track, and the Goal 1
 * background population are embedded as JSON by
 * scripts/EUI_PolarVantageWebPage.py. This file draws four coupled canvas
 * views over that payload, keeps one selection and one time cursor shared
 * between them, and talks to a running JHelioviewer over the SAMP web
 * profile.
 *
 * All text taken from the data is inserted with textContent, never as HTML:
 * SOOP names, observation modes, and sequence identifiers come from an
 * instrument catalogue and are treated as untrusted strings.
 *
 * The canvases read every colour back out of the stylesheet as a custom
 * property and repaint on a theme change, so no palette value is duplicated
 * here.
 */

(function () {
  "use strict";

  var dataNode = document.querySelector('script[type="application/json"]');
  var payload = dataNode ? JSON.parse(dataNode.textContent) : {};
  var sequences = payload.sequences || [];
  var track = payload.track || {};
  var population = payload.population || {};
  var productList = (payload.products || []).filter(function (item) {
    return item.count > 0;
  });
  var constants = payload.constants || {};
  var R_SUN_AS = constants.solarRadiusArcsec || 959.63;
  var PLATE_ARCSEC = constants.hriPlateScaleArcsec || 0.492;
  var AU_KM = constants.auKm || 1.495978707e8;
  var ARCSEC_PER_RADIAN = constants.arcsecPerRadian || 206264.806;
  var ECLIPTIC_LIMIT = constants.eclipticLimitDeg || 7.25;

  var servePort = payload.transport && payload.transport.servePort
    ? payload.transport.servePort
    : 8000;
  var servePath = payload.transport && payload.transport.servePath
    ? payload.transport.servePath
    : "eui_PolarVantageWeb/index.html";

  var THEME_KEY = "praline-polar-theme";
  var MONO = 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, monospace';
  var DAY_MS = 86400000;

  var byId = {};
  var productById = {};
  var i;
  for (i = 0; i < productList.length; i += 1) {
    productById[productList[i].key] = productList[i];
  }
  for (i = 0; i < sequences.length; i += 1) {
    byId[sequences[i].id] = sequences[i];
  }

  var el = {
    hub: document.getElementById("hub-status"),
    hubText: document.getElementById("hub-status-text"),
    themeToggle: document.getElementById("theme-toggle"),
    themeToggleText: document.getElementById("theme-toggle-text"),
    helpToggle: document.getElementById("help-toggle"),
    helpPanel: document.getElementById("help-panel"),
    transportNotice: document.getElementById("transport-notice"),
    serveCommand: document.getElementById("serve-command"),
    copyServeCommand: document.getElementById("copy-serve-command"),
    servedPageLink: document.getElementById("served-page-link"),
    toast: document.getElementById("toast"),
    dock: document.getElementById("dock"),
    dockProduct: document.getElementById("dock-product"),
    dockTitle: document.getElementById("dock-title"),
    dockMeta: document.getElementById("dock-meta"),
    dockStats: document.getElementById("dock-stats"),
    dockOpen: document.getElementById("dock-open"),
    dockPolar: document.getElementById("dock-open-polar"),
    dockBrowser: document.getElementById("dock-browser"),
    dockCopy: document.getElementById("dock-copy"),
    dockClose: document.getElementById("dock-close"),
    deckSlider: document.getElementById("deck-time"),
    deckEpoch: document.getElementById("deck-epoch"),
    deckReadout: document.getElementById("deck-readout"),
    ribbonReadout: document.getElementById("ribbon-readout"),
    ribbonHold: document.getElementById("ribbon-hold"),
    ribbonPolar: document.getElementById("ribbon-polar"),
    deckZoom: document.getElementById("deck-zoom"),
    deckReset: document.getElementById("deck-reset"),
    planeZoom: document.getElementById("plane-zoom"),
    planeReset: document.getElementById("plane-reset"),
    ribbonZoomOut: document.getElementById("ribbon-zoom"),
    ribbonReset: document.getElementById("ribbon-reset"),
    atlasZoom: document.getElementById("atlas-zoom"),
    atlasReset: document.getElementById("atlas-reset"),
    statOverlap: document.getElementById("stat-overlap"),
    statSpan: document.getElementById("stat-span")
  };

  /* ------------------------------------------------------------ formatting */

  function pad2(value) {
    return value < 10 ? "0" + value : String(value);
  }

  function fmtDate(ms) {
    var d = new Date(ms);
    return d.getUTCFullYear() + "-" + pad2(d.getUTCMonth() + 1) + "-" +
      pad2(d.getUTCDate());
  }

  function fmtDateTime(ms) {
    var d = new Date(ms);
    return fmtDate(ms) + " " + pad2(d.getUTCHours()) + ":" +
      pad2(d.getUTCMinutes());
  }

  function fmtNumber(value, digits) {
    if (value === null || value === undefined || !isFinite(value)) {
      return "—";
    }
    return value.toFixed(digits);
  }

  function fmtSigned(value, digits) {
    if (value === null || value === undefined || !isFinite(value)) {
      return "—";
    }
    /* A real minus sign, as the other browsers print, so a negative latitude
     * cannot be misread as a dash separating two fields. */
    return (value < 0 ? "−" : "+") + Math.abs(value).toFixed(digits);
  }

  function fmtDuration(seconds) {
    if (!seconds && seconds !== 0) {
      return "—";
    }
    var hours = seconds / 3600;
    if (hours < 1) {
      return Math.round(seconds / 60) + " min";
    }
    if (hours < 48) {
      return hours.toFixed(1) + " h";
    }
    return (hours / 24).toFixed(1) + " d";
  }

  function productLabel(key) {
    return productById[key] ? productById[key].label : key;
  }

  /* The one key, built the way the sequence browser builds it: colour for
     the product, shape for the on-disk / occulted split. Used by the legend
     strip, the product chips and the dock, so all three and the marks
     themselves are read as the same key. */
  /* A key stands for a product, or - given a direction - for one candidate
     of that product, in which case it carries that candidate's pole step. */
  function productKeyNode(key, className, direction) {
    var span = document.createElement("span");
    span.className = className + " " + className + "--" + productShape(key);
    span.setAttribute("data-product-key", key);
    if (direction) {
      span.setAttribute("data-pole-key", direction);
    }
    span.style.background = keyColour(key, direction);
    return span;
  }

  function keyColour(key, direction) {
    var colour = productColour(key);
    return direction ? poleShade(colour, direction) : colour;
  }

  /* Every key already on the page, repainted in the current theme's step. */
  function repaintProductKeys() {
    Array.prototype.forEach.call(
      document.querySelectorAll("[data-product-key]"),
      function (node) {
        node.style.background = keyColour(
          node.getAttribute("data-product-key"),
          node.getAttribute("data-pole-key")
        );
      }
    );
  }

  function pixelKm(distanceAu) {
    return PLATE_ARCSEC * distanceAu * AU_KM / ARCSEC_PER_RADIAN;
  }

  /* ---------------------------------------------------------------- theme */

  var C = {};

  function cssToken(name) {
    return getComputedStyle(document.documentElement)
      .getPropertyValue(name)
      .trim();
  }

  function readTokens() {
    C = {
      ink: cssToken("--text-primary"),
      muted: cssToken("--text-secondary"),
      faint: cssToken("--text-muted"),
      rule: cssToken("--line"),
      ruleStrong: cssToken("--line-strong"),
      brass: cssToken("--series-ecliptic"),
      surface: cssToken("--surface-1"),
      sunk: cssToken("--surface-sunk"),
      sunCore: cssToken("--sun-core"),
      sunMid: cssToken("--sun-mid"),
      sunEdge: cssToken("--sun-edge")
    };
  }

  /* ------------------------------------------------------ the one encoding
   *
   * Hue is the product, on this page exactly as in the sequence browser.
   * The pole is not a colour here and must not become one: every view
   * already states it by position - height out of the equatorial plane in
   * the deck, the sign of the latitude axis in the plane and the ribbon,
   * which side of the disk a footprint sits on in the atlas - and the hover
   * chip, the dock and the readouts all name it in words.
   *
   * The two steps of each product's colour come from the payload, which the
   * builder fills from the one shared table, so a theme switch repaints the
   * canvases in the other step rather than in a second palette.
   */
  var currentTheme = "dark";

  function productColour(key) {
    var spec = productById[key];
    if (!spec || !spec.colour) {
      return C.faint;
    }
    return currentTheme === "light" ? spec.colour.light : spec.colour.dark;
  }

  function productShape(key) {
    var spec = productById[key];
    return spec && spec.shape === "square" ? "square" : "circle";
  }

  /* ------------------------------------------------------- pole, by shade
   *
   * Hue is the product. Which pole a candidate points at is the second thing
   * this page is about, and at a 3-pixel mark it is the one distinction
   * shape cannot carry: an outline, a notch or a half-fill is invisible at
   * that size, and a bar in the ribbon is two pixels wide. Lightness is what
   * survives - it is half of why the old blue-against-orange worked - so the
   * pole is the lighter or the deeper step of the product's own colour.
   *
   * North is the lighter step and south the deeper one, the same way round
   * in both themes, so the reading does not invert when the surface does.
   * Neither step is the "real" colour with the other a fade of it: they are
   * a pair, because neither pole is the lesser observation.
   *
   * The pair is not symmetric, though. A step taken *towards* the page's own
   * surface loses contrast against it - a deepened mark on the dark surface,
   * a lightened one on the light surface - so that direction takes the
   * smaller shift and the readable direction takes the larger. The two steps
   * stay as far apart as a symmetric pair would, and neither sinks into the
   * background it is drawn on.
   */
  var POLE_AWAY = 0.34;
  var POLE_TOWARD = 0.22;

  function mixHex(hex, toward, amount) {
    var value = String(hex).replace("#", "");
    if (value.length !== 6) {
      return hex;
    }
    var out = "#";
    var k;
    var channel;
    for (k = 0; k < 3; k += 1) {
      channel = parseInt(value.slice(k * 2, k * 2 + 2), 16);
      channel = Math.round(channel + (toward - channel) * amount);
      channel = Math.max(0, Math.min(255, channel));
      out += (channel < 16 ? "0" : "") + channel.toString(16);
    }
    return out;
  }

  function poleShade(colour, direction) {
    var light = currentTheme === "light";
    return direction === "south"
      ? mixHex(colour, 0, light ? POLE_AWAY : POLE_TOWARD)
      : mixHex(colour, 255, light ? POLE_TOWARD : POLE_AWAY);
  }

  /* One candidate's colour: its product's hue at its pole's step. */
  function candidateColour(item) {
    return poleShade(productColour(item.product), item.direction);
  }

  /* One mark, drawn in the shape its product carries. A square is the
     occulted observation: the disk is blocked, so it is not what a circle
     on this page means. */
  function markPath(g, shape, x, y, radius) {
    g.beginPath();
    if (shape === "square") {
      var side = radius * 1.78;
      g.rect(x - side / 2, y - side / 2, side, side);
      return;
    }
    g.arc(x, y, radius, 0, Math.PI * 2);
  }

  function applyTheme(theme) {
    currentTheme = theme;
    document.documentElement.setAttribute("data-theme", theme);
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

  /* ---------------------------------------------------------------- toast */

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

  /* ------------------------------------------------------------ transport */

  var loopbackHosts = ["127.0.0.1", "localhost", "::1", "[::1]"];
  var isServed = window.location.protocol === "http:" ||
    window.location.protocol === "https:";
  var isLoopback = isServed &&
    (loopbackHosts.indexOf(window.location.hostname) !== -1 ||
      /\.localhost$/.test(window.location.hostname));
  /* Served from somewhere that is not this machine: a reader here can act on
   * neither the serve command nor the file:// recovery panel. */
  var isPublic = isServed && !isLoopback;

  function shellQuote(value) {
    return /^[A-Za-z0-9._\/-]+$/.test(value) ? value : "'" + value + "'";
  }

  function setupTransportNotice() {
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
    if (isServed) {
      return;
    }
    var here = decodeURIComponent(window.location.pathname);
    var marker = here.lastIndexOf("/eui_PolarVantageWeb/");
    var directory = marker === -1 ? "." : here.slice(0, marker);
    el.serveCommand.textContent = "python -m http.server --bind 127.0.0.1 " +
      "--directory " + shellQuote(directory || "/") + " " + servePort;
    el.servedPageLink.href = "http://127.0.0.1:" + servePort + "/" + servePath;
    el.transportNotice.hidden = false;
  }

  /* ----------------------------------------------------------------- SAMP */

  var sampMeta = {
    "samp.name": "PRALINE EUI polar vantage",
    "samp.description":
      "Solar Orbiter EUI polar sequence inventory, all products",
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
      "PRALINE EUI polar vantage",
      sampMeta,
      callableClient,
      subscriptions
    );
  }

  /*
   * Probe briefly, then stop. An unbounded interval on the published site is
   * a request the browser may refuse — Safari cannot do Web SAMP, and Chrome
   * gates loopback behind a Local Network Access grant — so it would mean a
   * failed request every few seconds for every visitor not running the
   * viewer. The badge stays clickable so a reader can ask again.
   */
  var HUB_FAST_MS = 8000;
  var HUB_SLOW_MS = 30000;
  var HUB_FAST_ATTEMPTS = 4;
  var HUB_MAX_ATTEMPTS = 8;
  var hubFailures = 0;
  var hubTimer = null;
  var hubGaveUp = false;

  function setHubState(available) {
    hubAvailable = Boolean(available);
    if (available) {
      hubFailures = 0;
      hubGaveUp = false;
    } else {
      hubFailures += 1;
    }
    var nextState = available
      ? "live"
      : hubGaveUp ? "blocked" : "offline";
    el.hub.setAttribute("data-state", nextState);
    el.hub.title = available
      ? "Connected to a SAMP hub."
      : !isServed
        ? "Open this page over HTTP to reach the SAMP hub."
        : isPublic
          ? "No SAMP hub answered. Either JHelioviewer is not running, or " +
            "this browser blocked the connection — Safari cannot do Web " +
            "SAMP, and Chrome asks once for local network access."
          : "No SAMP hub answered. Start JHelioviewer and check again.";
    el.hubText.textContent = available
      ? "JHelioviewer available"
      : !isServed
        ? "Direct loading needs the served page"
        : hubGaveUp
          ? "JHelioviewer not detected · check again"
          : "JHelioviewer not detected";
  }

  function scheduleHubPoll() {
    if (hubTimer !== null) {
      window.clearTimeout(hubTimer);
      hubTimer = null;
    }
    if (!connector || !window.samp) {
      return;
    }
    if (!hubAvailable && hubFailures >= HUB_MAX_ATTEMPTS) {
      hubGaveUp = true;
      setHubState(false);
      return;
    }
    hubTimer = window.setTimeout(
      pollHub,
      hubAvailable || hubFailures < HUB_FAST_ATTEMPTS
        ? HUB_FAST_MS
        : HUB_SLOW_MS
    );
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

  function recheckHub() {
    if (!connector || !window.samp || hubAvailable) {
      return;
    }
    hubFailures = 0;
    hubGaveUp = false;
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
    var requestId = params.requestId || "";
    var pending = clearPendingState(requestId);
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
      /* the browser will handle an unusual but valid link itself */
    }
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  }

  function openState(item, which) {
    var relative = which === "polar" ? item.polarState : item.state;
    var url = relative ? absoluteUrl(relative) : item.sidcState;
    var label = item.id + (which === "polar" ? " (polar window)" : "");
    if (!url) {
      toast("No JHelioviewer state is available for " + item.id + ".", "warn");
      return;
    }
    if (!connector) {
      downloadUrl(url);
      toast("Downloaded the state file for " + label + ".");
      return;
    }
    var requestId = item.id + "-" + which + "-" + String(Date.now());
    toast("Connecting to JHelioviewer for " + label + "…");
    rememberPendingState(requestId, label);
    sampSend(
      payload.jhelioviewer.stateMtype,
      { url: url, requestId: requestId },
      function () {
        toast(
          "JHelioviewer received " + label +
            "; waiting for the state to finish loading."
        );
      },
      function () {
        clearPendingState(requestId);
        downloadUrl(url);
        toast(
          "No JHelioviewer responded, so the state file was downloaded " +
            "instead.",
          "warn"
        );
      }
    );
  }

  function browserHref(item) {
    var spec = productById[item.product];
    var base = spec ? spec.browser : "";
    if (!base) {
      return "";
    }
    var url;
    if (isLoopback) {
      url = new URL(window.location.href);
      url.port = String(servePort);
      url.pathname = "/" + base;
      url.search = "?population=polar";
    } else {
      url = new URL("../" + base, window.location.href);
      url.search = "?population=polar";
    }
    url.hash = "#" + item.id;
    return url.href;
  }

  /* -------------------------------------------------------- shared state */

  var N = (track.t || []).length;
  var TX = new Float64Array(N);
  var TY = new Float64Array(N);
  var TZ = new Float64Array(N);
  var EX = new Float64Array(N);
  var EY = new Float64Array(N);
  var EZ = new Float64Array(N);

  (function buildVectors() {
    var k;
    var lat;
    var lon;
    var r;
    for (k = 0; k < N; k += 1) {
      lat = track.b0Deg[k] * Math.PI / 180;
      lon = track.lonInertialDeg[k] * Math.PI / 180;
      r = track.distanceAu[k];
      TX[k] = r * Math.cos(lat) * Math.cos(lon);
      TY[k] = r * Math.cos(lat) * Math.sin(lon);
      TZ[k] = r * Math.sin(lat);
      lat = track.earthB0Deg[k] * Math.PI / 180;
      lon = track.earthLonDeg[k] * Math.PI / 180;
      EX[k] = Math.cos(lat) * Math.cos(lon);
      EY[k] = Math.cos(lat) * Math.sin(lon);
      EZ[k] = Math.sin(lat);
    }
  }());

  function indexAt(ms) {
    if (!N) {
      return 0;
    }
    var lo = 0;
    var hi = N - 1;
    var mid;
    while (lo < hi) {
      mid = (lo + hi) >> 1;
      if (track.t[mid] < ms) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    if (lo > 0 &&
        Math.abs(track.t[lo - 1] - ms) < Math.abs(track.t[lo] - ms)) {
      lo -= 1;
    }
    return lo;
  }

  for (i = 0; i < sequences.length; i += 1) {
    sequences[i].i = sequences[i].t !== undefined
      ? indexAt(sequences[i].t)
      : 0;
  }

  var state = { epoch: 0, selected: null };
  var subscribers = [];

  function onChange(handler) {
    subscribers.push(handler);
  }

  function setState(patch) {
    var key;
    var k;
    for (key in patch) {
      if (Object.prototype.hasOwnProperty.call(patch, key)) {
        state[key] = patch[key];
      }
    }
    for (k = 0; k < subscribers.length; k += 1) {
      subscribers[k]();
    }
  }

  /* --------------------------------------------------------- canvas shell */

  function setupCanvas(id, draw) {
    var canvas = document.getElementById(id);
    var context = canvas.getContext("2d");
    var stage = canvas.parentNode;
    /* Read the attribute height once: it is the resting height, and
       assigning canvas.height rewrites the attribute, so re-reading it
       inside the resize handler would multiply the backing store by the
       device pixel ratio on every tick. Expanded, the stage owns the height
       instead and the canvas is laid over it, so measuring the stage cannot
       feed the canvas's own height back into the layout. */
    var restingHeight = parseInt(canvas.getAttribute("height"), 10) || 400;
    var view = {
      canvas: canvas,
      ctx: context,
      w: 0,
      h: restingHeight,
      hit: [],
      hover: null,
      dragging: false,
      panned: false
    };
    var lastWidth = -1;
    var lastHeight = -1;

    function measuredHeight() {
      if (!stage || !stage.hasAttribute("data-fill")) {
        return restingHeight;
      }
      return Math.max(240, Math.round(stage.clientHeight));
    }

    function resize() {
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var width = Math.max(280, Math.round(canvas.clientWidth));
      var height = measuredHeight();
      if (width === lastWidth && height === lastHeight) {
        draw(view);
        return;
      }
      lastWidth = width;
      lastHeight = height;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.height = height + "px";
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      view.w = width;
      view.h = height;
      draw(view);
    }

    view.resize = resize;
    view.draw = function () {
      draw(view);
    };
    if (window.ResizeObserver) {
      var observer = new window.ResizeObserver(resize);
      observer.observe(canvas);
      if (stage) {
        observer.observe(stage);
      }
    } else {
      window.addEventListener("resize", resize);
    }
    resize();
    return view;
  }

  /* The hover chip.
   *
   * `tip` is the shared shape every browser's chip uses: `value` is the one
   * reading this view plots, `swatch` and `label` are the colour key and what
   * the mark is, `id` is the sequence identifier, and `lines` is the
   * supporting detail. Only the placement below is specific to a canvas.
   */
  function makeTip(id, host) {
    var node = document.getElementById(id);
    return {
      show: function (x, y, tip) {
        var k;
        var line;
        node.textContent = "";

        line = document.createElement("div");
        line.appendChild(document.createElement("strong"))
          .textContent = tip.value;
        node.appendChild(line);

        line = document.createElement("div");
        line.className = "tooltip__row";
        var key = document.createElement("span");
        key.className = "tooltip__key tooltip__key--" +
          (tip.swatchShape === "square" ? "square" : "circle");
        key.style.background = tip.swatch;
        line.appendChild(key);
        var name = document.createElement("span");
        name.textContent = tip.label;
        line.appendChild(name);
        node.appendChild(line);

        line = document.createElement("div");
        line.className = "tooltip__id";
        line.textContent = tip.id;
        node.appendChild(line);

        for (k = 0; k < tip.lines.length; k += 1) {
          line = document.createElement("div");
          line.className = "tooltip__line";
          line.textContent = tip.lines[k];
          node.appendChild(line);
        }

        node.style.opacity = "1";
        var box = host.getBoundingClientRect();
        var tw = node.offsetWidth;
        var th = node.offsetHeight;
        var left = x + 14;
        var top = y - th - 12;
        if (left + tw > box.width - 6) {
          left = x - tw - 14;
        }
        if (top < 4) {
          top = y + 16;
        }
        node.style.left = Math.max(4, left) + "px";
        node.style.top = top + "px";
      },
      hide: function () {
        node.style.opacity = "0";
      }
    };
  }

  function drawText(g, text, x, y, colour, font, align, baseline) {
    g.fillStyle = colour;
    g.font = font;
    g.textAlign = align || "left";
    g.textBaseline = baseline || "alphabetic";
    g.fillText(text, x, y);
  }

  function pointerPosition(canvas, event) {
    var box = canvas.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  function nearestHit(hits, x, y) {
    var best = null;
    var bestDistance = Infinity;
    var k;
    var distance;
    for (k = 0; k < hits.length; k += 1) {
      distance = Math.hypot(hits[k].x - x, hits[k].y - y);
      if (distance < hits[k].r && distance < bestDistance) {
        best = hits[k];
        bestDistance = distance;
      }
    }
    return best;
  }

  /* ------------------------------------------------------- data-space zoom
   *
   * Zooming narrows the domain a view maps onto its pixels; it never scales
   * the finished picture. A mark therefore keeps its size in pixels while
   * the marks move apart, which is the whole point: two candidates a pixel
   * apart in the resting view are eight pixels apart at 8x and can be told
   * from one another, hovered, and clicked separately. No plotted value
   * changes, so a zoomed view is the same inventory read closer.
   *
   * The state is a factor `k` and a centre in [0, 1] of the resting domain.
   * The centre is clamped so the visible window always stays inside that
   * domain: a view can be zoomed and panned but never lost.
   */
  function makeZoom(maxScale) {
    return { k: 1, cx: 0.5, cy: 0.5, max: maxScale || 20, locked: false };
  }

  function zoomClamp(z) {
    var half;
    z.k = Math.min(z.max, Math.max(1, z.k));
    half = 0.5 / z.k;
    z.cx = Math.min(1 - half, Math.max(half, z.cx));
    z.cy = z.locked ? 0.5 : Math.min(1 - half, Math.max(half, z.cy));
  }

  function zoomSpan(z, lo, hi, axis) {
    var centre = axis === "y" ? z.cy : z.cx;
    var span = (hi - lo) / (axis === "y" && z.locked ? 1 : z.k);
    var mid = lo + centre * (hi - lo);
    return [mid - span / 2, mid + span / 2];
  }

  /* Zoom about the pointer: the domain value under `fx`, `fy` — fractions of
   * the visible window, measured from its low end on each axis — is the one
   * value that does not move. */
  function zoomAt(z, factor, fx, fy) {
    var before = z.k;
    var ux = z.cx - 0.5 / before + fx / before;
    var uy = z.cy - 0.5 / before + fy / before;
    z.k = Math.min(z.max, Math.max(1, before * factor));
    if (z.k === before) {
      return false;
    }
    z.cx = ux + 0.5 / z.k - fx / z.k;
    if (!z.locked) {
      z.cy = uy + 0.5 / z.k - fy / z.k;
    }
    zoomClamp(z);
    return true;
  }

  function zoomPan(z, fx, fy) {
    z.cx -= fx / z.k;
    if (!z.locked) {
      z.cy -= fy / z.k;
    }
    zoomClamp(z);
  }

  function zoomReset(z) {
    z.k = 1;
    z.cx = 0.5;
    z.cy = 0.5;
  }

  /* A plain wheel belongs to the page: these views are close to a screen
   * tall, and a reader scrolling past one should not have it zoom instead.
   * Zooming takes the modifier the platform already uses for zooming — which
   * a trackpad pinch sends on its own — or full screen, where there is no
   * page left to scroll.
   */
  function wheelZooms(view, event) {
    return Boolean(event.ctrlKey || event.metaKey ||
      (expandedKey && viewByKey[expandedKey] === view));
  }

  /* Wire one canvas for zooming and panning.
   *
   * `frame` reports the rectangle the data occupies, so a wheel anywhere
   * over the view zooms about the point under the pointer. `pick` reports
   * what is under it, so a double-click on a mark is not read as a request
   * to reset the view. A drag that moved is a pan, not a click, so panning
   * never selects the sequence it happens to finish over.
   */
  function attachZoom(view, zoom, frame, pick, onChange) {
    var canvas = view.canvas;
    var drag = null;

    function fractions(at) {
      var box = frame(view);
      return {
        x: Math.min(1, Math.max(0, (at.x - box.l) / box.w)),
        y: Math.min(1, Math.max(0, (box.t + box.h - at.y) / box.h))
      };
    }

    canvas.addEventListener("wheel", function (event) {
      var at;
      var f;
      if (!wheelZooms(view, event)) {
        return;
      }
      at = pointerPosition(canvas, event);
      f = fractions(at);
      event.preventDefault();
      if (zoomAt(zoom, event.deltaY > 0 ? 1 / 1.18 : 1.18, f.x, f.y)) {
        onChange();
      }
    }, { passive: false });

    canvas.addEventListener("pointerdown", function (event) {
      if (event.button !== 0) {
        return;
      }
      view.panned = false;
      drag = {
        x: event.clientX,
        y: event.clientY,
        cx: zoom.cx,
        cy: zoom.cy,
        moved: 0
      };
      /* Capture only keeps a drag alive once the pointer leaves the canvas;
         a pointer the browser will not give up is a reason to pan without
         it, never a reason to abandon the drag. */
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch (error) {
        drag.uncaptured = true;
      }
    });

    canvas.addEventListener("pointermove", function (event) {
      if (!drag) {
        return;
      }
      var box = frame(view);
      var dx = event.clientX - drag.x;
      var dy = event.clientY - drag.y;
      drag.moved = Math.max(drag.moved, Math.hypot(dx, dy));
      if (drag.moved < 3) {
        return;
      }
      view.dragging = true;
      zoom.cx = drag.cx;
      zoom.cy = drag.cy;
      zoomPan(zoom, dx / box.w, -dy / box.h);
      onChange();
    });

    function endDrag() {
      if (!drag) {
        return;
      }
      view.panned = drag.moved >= 3;
      view.dragging = false;
      drag = null;
    }

    canvas.addEventListener("pointerup", endDrag);
    canvas.addEventListener("pointercancel", endDrag);

    canvas.addEventListener("dblclick", function (event) {
      var at = pointerPosition(canvas, event);
      if (pick && pick(at)) {
        return;
      }
      if (zoom.k !== 1) {
        zoomReset(zoom);
        onChange();
      }
    });
  }

  /* The mark under the pointer is drawn emphasised, so what a click will
   * select is never in doubt in a crowded corner of a view. */
  function setHover(view, id) {
    var next = id || null;
    if (view.hover === next) {
      return;
    }
    view.hover = next;
    view.draw();
  }

  function panCursor(view, hit) {
    if (view.dragging) {
      return "grabbing";
    }
    return hit ? "pointer" : "grab";
  }

  /* ------------------------------------------------------------ axis ticks */

  var NICE_STEPS = [1, 2, 2.5, 5, 10];

  function niceStep(span, target) {
    var raw = Math.abs(span) / Math.max(1, target);
    var magnitude = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10));
    var k;
    for (k = 0; k < NICE_STEPS.length; k += 1) {
      if (NICE_STEPS[k] * magnitude >= raw) {
        return NICE_STEPS[k] * magnitude;
      }
    }
    return 10 * magnitude;
  }

  function tickDigits(step) {
    var digits = 0;
    var scaled = step;
    while (digits < 6 && Math.abs(scaled - Math.round(scaled)) > 1e-9) {
      scaled *= 10;
      digits += 1;
    }
    return digits;
  }

  function ticksFor(lo, hi, target) {
    var step = niceStep(hi - lo, target);
    var values = [];
    var v = Math.ceil(lo / step) * step;
    while (v <= hi + step * 1e-6 && values.length < 400) {
      values.push(Math.abs(v) < step * 1e-6 ? 0 : v);
      v += step;
    }
    return { step: step, digits: tickDigits(step), values: values };
  }

  var MONTHS = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"
  ];

  /* Time ticks that survive zooming: years while the whole mission is in
   * view, then quarters, months, and days as the window closes in. */
  /* A zoomed window must never be undated: its first tick names the year,
   * and so does any tick on 1 January. Every other tick stays short. */
  function withYear(ticks) {
    if (ticks.length && !/^\d{4}$/.test(ticks[0].label) &&
        !/ \d{4}$/.test(ticks[0].label)) {
      ticks[0].label += " " + new Date(ticks[0].t).getUTCFullYear();
    }
    return ticks;
  }

  function timeTicks(lo, hi) {
    var out = [];
    var span = hi - lo;
    var years = span / (365.25 * DAY_MS);
    var start = new Date(lo);
    var year = start.getUTCFullYear();
    var month;
    var step;
    var ms;
    var day;
    if (years > 0.35) {
      step = years > 3 ? 12 : (years > 1.4 ? 3 : 1);
      month = Math.floor(start.getUTCMonth() / step) * step;
      while (true) {
        ms = Date.UTC(year, month, 1);
        if (ms > hi) {
          break;
        }
        if (ms >= lo) {
          out.push({
            t: ms,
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
    step = span > 60 * DAY_MS ? 10 : (span > 14 * DAY_MS ? 2 : 1);
    ms = Date.UTC(year, start.getUTCMonth(), start.getUTCDate());
    while (ms <= hi) {
      if (ms >= lo) {
        day = new Date(ms);
        out.push({
          t: ms,
          label: MONTHS[day.getUTCMonth()] + " " + day.getUTCDate() +
            (day.getUTCMonth() === 0 && day.getUTCDate() === 1
              ? " " + day.getUTCFullYear()
              : "")
        });
      }
      ms += step * DAY_MS;
    }
    return withYear(out);
  }

  /* ------------------------------------------------------- product chips */

  var DECK_DEFAULT = { hrieuv: true, fsi174: true, fsi304: true };
  var RIBBON_DEFAULT = {};
  productList.forEach(function (spec) {
    RIBBON_DEFAULT[spec.key] = true;
  });
  var ATLAS_PRODUCTS = ["hrieuv", "hrilya"];

  /* The `Show` chips are this page's product key as well as its filter -
   * the read-only legend that used to state the same six colours above them
   * is gone. They isolate the way the sequence browser's do, for the same
   * reason: zoomed into a crowded stretch of orbit, picking out one product
   * is the whole point, and six independent toggles made it five clicks.
   *
   * Each view keeps its own map rather than sharing one. These are four
   * projections with different defaults - the atlas draws only the two HRI
   * channels, the deck opens on the three busiest - and a reader narrowing
   * the atlas to HRI Lyman-alpha is not asking the ribbon to forget the
   * other five. */
  function buildChips(containerId, keys, defaults, onToggle) {
    var container = document.getElementById(containerId);
    var shown = {};
    var present = [];
    var k;
    var spec;
    var chip;

    function sync() {
      var everyOne = present.every(function (key) {
        return shown[key];
      });
      container.querySelectorAll("[data-product]").forEach(function (button) {
        button.setAttribute(
          "aria-pressed",
          shown[button.getAttribute("data-product")] ? "true" : "false"
        );
      });
      reset.hidden = everyOne;
    }

    function choose(key, additive) {
      if (additive) {
        var others = present.some(function (other) {
          return other !== key && shown[other];
        });
        /* Never let the additive gesture empty a view: with nothing else
           shown, removing the last product would blank the canvas with every
           chip off and no obvious way back. */
        shown[key] = others ? !shown[key] : true;
      } else {
        var only = present.every(function (other) {
          return Boolean(shown[other]) === (other === key);
        });
        present.forEach(function (other) {
          shown[other] = only || other === key;
        });
      }
      sync();
      onToggle();
    }

    for (k = 0; k < keys.length; k += 1) {
      spec = productById[keys[k]];
      if (!spec) {
        continue;
      }
      present.push(spec.key);
      shown[spec.key] = Boolean(defaults[spec.key]);
      chip = document.createElement("button");
      chip.type = "button";
      chip.className = "chip chip--product";
      chip.setAttribute("aria-pressed", shown[spec.key] ? "true" : "false");
      chip.setAttribute("data-product", spec.key);
      chip.title = "Show only " + spec.label +
        " · \u2318/ctrl-click to add it to the current selection";
      chip.appendChild(productKeyNode(spec.key, "chip__key"));
      chip.appendChild(
        document.createTextNode(spec.label + " · " + spec.count)
      );
      container.appendChild(chip);
      chip.addEventListener("click", function (event) {
        choose(
          event.currentTarget.getAttribute("data-product"),
          event.metaKey || event.ctrlKey || event.shiftKey
        );
      });
    }

    var reset = document.createElement("button");
    reset.type = "button";
    reset.className = "chip chip--reset";
    reset.title = "Show every product again";
    reset.textContent = "Show all";
    reset.addEventListener("click", function () {
      present.forEach(function (key) {
        shown[key] = true;
      });
      sync();
      onToggle();
    });
    container.appendChild(reset);

    sync();
    return shown;
  }

  function visibleSequences(shown) {
    return sequences.filter(function (item) {
      return shown[item.product];
    });
  }

  /* =================================================== VIEW 1: ORBIT DECK */

  var R_SUN_AU = 0.004650;
  var SUN_EXAGGERATION = 12;
  var camera = {
    az: -1.05,
    el: 0.42,
    dist: 5.2,
    zoom: 1.12,
    panX: 0,
    panY: 0
  };
  var DECK_ZOOM_MIN = 0.55;
  var DECK_ZOOM_MAX = 9;
  var deckShown;
  var deck;
  var deckTip;

  function cameraBasis() {
    var ce = Math.cos(camera.el);
    var se = Math.sin(camera.el);
    var ca = Math.cos(camera.az);
    var sa = Math.sin(camera.az);
    return {
      forward: [ce * ca, ce * sa, se],
      right: [-sa, ca, 0],
      up: [-se * ca, -se * sa, ce]
    };
  }

  function deckCentre(view) {
    return {
      x: view.w / 2 + camera.panX,
      y: view.h / 2 + view.h * 0.02 + camera.panY
    };
  }

  function makeProjection(view) {
    var B = cameraBasis();
    var focal = Math.min(view.w, view.h) * 0.55 * camera.zoom * camera.dist;
    var centre = deckCentre(view);
    var cx = centre.x;
    var cy = centre.y;
    return function (x, y, z) {
      var depth = x * B.forward[0] + y * B.forward[1] + z * B.forward[2];
      var k = focal / Math.max(0.4, camera.dist - depth);
      return [
        cx + (x * B.right[0] + y * B.right[1] + z * B.right[2]) * k,
        cy - (x * B.up[0] + y * B.up[1] + z * B.up[2]) * k,
        depth,
        k
      ];
    };
  }

  function cross(a, b) {
    return [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0]
    ];
  }

  function normalise(a) {
    var m = Math.hypot(a[0], a[1], a[2]) || 1;
    return [a[0] / m, a[1] / m, a[2] / m];
  }

  function slerp(a, b, t) {
    var dot = Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
    var theta = Math.acos(dot);
    if (theta < 1e-4) {
      return a;
    }
    var s = Math.sin(theta);
    var k1 = Math.sin((1 - t) * theta) / s;
    var k2 = Math.sin(t * theta) / s;
    return normalise([
      a[0] * k1 + b[0] * k2,
      a[1] * k1 + b[1] * k2,
      a[2] * k1 + b[2] * k2
    ]);
  }

  /* The orbit track is context, not a series, so it is drawn in the one
     recessive ink the sequence browser draws its own orbit line in - not a
     categorical hue, which on this page would read as a product. It used to
     run blue above the equator and orange below, which put a second meaning
     on two of the product colours. Latitude is still legible on the deck
     without it: the track's own height out of the equatorial plane is the
     quantity, and the drop lines measure it. */
  function trackColour() {
    return C.muted;
  }

  var observedStart = 0;
  var observedEnd = 0;

  function drawDeck(view) {
    var g = view.ctx;
    var project = makeProjection(view);
    var right = cameraBasis().right;
    var epoch = state.epoch;
    var a;
    var t;
    var p;
    var q;
    var k;

    g.clearRect(0, 0, view.w, view.h);
    if (!N) {
      drawText(
        g,
        "No orbit track available; the geometry file was not found.",
        18,
        28,
        C.faint,
        "12px " + MONO
      );
      return;
    }

    /* solar equatorial reference grid, labelled along the screen-right edge */
    g.lineWidth = 1;
    var rings = [0.3, 0.6, 0.9, 1.15];
    for (k = 0; k < rings.length; k += 1) {
      g.beginPath();
      for (a = 0; a <= 360; a += 6) {
        t = a * Math.PI / 180;
        p = project(rings[k] * Math.cos(t), rings[k] * Math.sin(t), 0);
        if (a) {
          g.lineTo(p[0], p[1]);
        } else {
          g.moveTo(p[0], p[1]);
        }
      }
      g.strokeStyle = C.rule;
      g.globalAlpha = 0.85;
      g.stroke();
      g.globalAlpha = 1;
      p = project(rings[k] * right[0], rings[k] * right[1], 0);
      drawText(
        g,
        rings[k].toFixed(1) + " AU",
        p[0] + 5,
        p[1] - 3,
        C.faint,
        "9px " + MONO,
        "left",
        "bottom"
      );
    }
    for (a = 0; a < 360; a += 30) {
      t = a * Math.PI / 180;
      p = project(0.16 * Math.cos(t), 0.16 * Math.sin(t), 0);
      q = project(1.15 * Math.cos(t), 1.15 * Math.sin(t), 0);
      g.beginPath();
      g.moveTo(p[0], p[1]);
      g.lineTo(q[0], q[1]);
      g.strokeStyle = C.rule;
      g.globalAlpha = 0.5;
      g.stroke();
      g.globalAlpha = 1;
    }

    /* the ecliptic: Earth's own plane, traced through the daily ephemeris */
    g.beginPath();
    for (k = 0; k < N; k += 2) {
      p = project(EX[k], EY[k], EZ[k]);
      if (k) {
        g.lineTo(p[0], p[1]);
      } else {
        g.moveTo(p[0], p[1]);
      }
    }
    g.strokeStyle = C.brass;
    g.lineWidth = 1.4;
    g.globalAlpha = 0.8;
    g.stroke();
    g.globalAlpha = 1;

    /* orbit, depth-sorted about the Sun so the far half draws first */
    var segments = [];
    for (k = 1; k < N; k += 1) {
      var pa = project(TX[k - 1], TY[k - 1], TZ[k - 1]);
      var pb = project(TX[k], TY[k], TZ[k]);
      segments.push({
        a: pa,
        b: pb,
        depth: (pa[2] + pb[2]) / 2,
        lat: track.b0Deg[k],
        k: k
      });
    }

    function strokeSegments(list) {
      var s;
      var j;
      var inside;
      for (j = 0; j < list.length; j += 1) {
        s = list[j];
        inside = track.t[s.k] >= observedStart && track.t[s.k] <= observedEnd;
        g.beginPath();
        g.moveTo(s.a[0], s.a[1]);
        g.lineTo(s.b[0], s.b[1]);
        g.strokeStyle = trackColour();
        g.globalAlpha = inside ? 0.85 : 0.2;
        g.lineWidth = inside ? 2 : 1.2;
        g.stroke();
      }
      g.globalAlpha = 1;
    }

    function drawDrops(far) {
      var j;
      g.lineWidth = 1;
      for (j = 0; j < N; j += 9) {
        p = project(TX[j], TY[j], TZ[j]);
        if ((p[2] <= 0) !== far) {
          continue;
        }
        if (track.t[j] < observedStart || track.t[j] > observedEnd) {
          continue;
        }
        q = project(TX[j], TY[j], 0);
        g.beginPath();
        g.moveTo(p[0], p[1]);
        g.lineTo(q[0], q[1]);
        g.strokeStyle = trackColour();
        g.globalAlpha = Math.min(0.5, Math.abs(track.b0Deg[j]) / 40);
        g.stroke();
      }
      g.globalAlpha = 1;
    }

    strokeSegments(segments.filter(function (s) {
      return s.depth <= 0;
    }));
    drawDrops(true);

    /* the Sun, its rotation axis, and the two visible-hemisphere boundaries */
    var origin = project(0, 0, 0);
    var sunRadius = R_SUN_AU * SUN_EXAGGERATION * origin[3];
    var gradient = g.createRadialGradient(
      origin[0],
      origin[1],
      0,
      origin[0],
      origin[1],
      sunRadius
    );
    gradient.addColorStop(0, C.sunCore);
    gradient.addColorStop(0.55, C.sunMid);
    gradient.addColorStop(1, C.sunEdge);
    g.beginPath();
    g.arc(origin[0], origin[1], sunRadius, 0, Math.PI * 2);
    g.fillStyle = gradient;
    g.fill();

    var axisLow = project(0, 0, -R_SUN_AU * SUN_EXAGGERATION * 2.1);
    var axisHigh = project(0, 0, R_SUN_AU * SUN_EXAGGERATION * 2.1);
    g.beginPath();
    g.moveTo(axisLow[0], axisLow[1]);
    g.lineTo(axisHigh[0], axisHigh[1]);
    g.strokeStyle = C.faint;
    g.lineWidth = 1;
    g.setLineDash([3, 3]);
    g.stroke();
    g.setLineDash([]);
    drawText(g, "N", axisHigh[0], axisHigh[1] - 5, C.faint,
      "650 10px " + MONO, "center", "bottom");
    drawText(g, "S", axisLow[0], axisLow[1] + 5, C.faint,
      "650 10px " + MONO, "center", "top");

    function greatCircle(direction, colour, dash) {
      var up = Math.abs(direction[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
      var e1 = normalise(cross(up, direction));
      var e2 = cross(direction, e1);
      var radius = R_SUN_AU * SUN_EXAGGERATION;
      var angle;
      var cosine;
      var sine;
      g.beginPath();
      for (angle = 0; angle <= 360; angle += 6) {
        t = angle * Math.PI / 180;
        cosine = Math.cos(t) * radius;
        sine = Math.sin(t) * radius;
        p = project(
          e1[0] * cosine + e2[0] * sine,
          e1[1] * cosine + e2[1] * sine,
          e1[2] * cosine + e2[2] * sine
        );
        if (angle) {
          g.lineTo(p[0], p[1]);
        } else {
          g.moveTo(p[0], p[1]);
        }
      }
      g.strokeStyle = colour;
      g.lineWidth = 1.6;
      g.setLineDash(dash);
      g.stroke();
      g.setLineDash([]);
    }

    var spacecraftDir = normalise([TX[epoch], TY[epoch], TZ[epoch]]);
    var earthDir = [EX[epoch], EY[epoch], EZ[epoch]];
    greatCircle(earthDir, C.brass, [4, 3]);
    greatCircle(spacecraftDir, trackColour(), []);

    drawDrops(false);
    strokeSegments(segments.filter(function (s) {
      return s.depth > 0;
    }));

    /* candidate markers, painted back to front */
    var marks = visibleSequences(deckShown);
    for (k = 0; k < marks.length; k += 1) {
      marks[k].deckPoint = project(
        TX[marks[k].i],
        TY[marks[k].i],
        TZ[marks[k].i]
      );
    }
    marks.sort(function (a, b) {
      return a.deckPoint[2] - b.deckPoint[2];
    });
    view.hit = [];
    for (k = 0; k < marks.length; k += 1) {
      var mark = marks[k];
      var radius = mark.product === "hrieuv" ? 3.6 : 2.4;
      var selected = state.selected === mark.id;
      var hovered = view.hover === mark.id;
      p = mark.deckPoint;
      markPath(g, productShape(mark.product), p[0], p[1],
        selected ? radius + 2.5 : radius);
      g.fillStyle = candidateColour(mark);
      g.globalAlpha = mark.product === "hrieuv" ? 0.95 : 0.68;
      g.fill();
      g.globalAlpha = 1;
      if (mark.product === "hrieuv" || selected || hovered) {
        g.lineWidth = selected ? 1.8 : 1;
        g.strokeStyle = selected || hovered ? C.ink : C.surface;
        g.stroke();
      }
      if (hovered && !selected) {
        g.beginPath();
        g.arc(p[0], p[1], radius + 4, 0, Math.PI * 2);
        g.strokeStyle = C.ink;
        g.lineWidth = 1;
        g.globalAlpha = 0.7;
        g.stroke();
        g.globalAlpha = 1;
      }
      view.hit.push({ x: p[0], y: p[1], r: radius + 4, item: mark });
    }

    /* Earth, both radius vectors, and the separation angle drawn as an arc */
    var earthPoint = project(earthDir[0], earthDir[1], earthDir[2]);
    g.beginPath();
    g.moveTo(origin[0], origin[1]);
    g.lineTo(earthPoint[0], earthPoint[1]);
    g.strokeStyle = C.brass;
    g.lineWidth = 1.3;
    g.globalAlpha = 0.9;
    g.stroke();
    g.globalAlpha = 1;
    g.beginPath();
    g.arc(earthPoint[0], earthPoint[1], 4.5, 0, Math.PI * 2);
    g.fillStyle = C.brass;
    g.fill();
    drawText(g, "Earth", earthPoint[0], earthPoint[1] - 9, C.brass,
      "10px " + MONO, "center", "bottom");

    var spacecraftPoint = project(TX[epoch], TY[epoch], TZ[epoch]);
    g.beginPath();
    g.moveTo(origin[0], origin[1]);
    g.lineTo(spacecraftPoint[0], spacecraftPoint[1]);
    g.strokeStyle = C.ink;
    g.lineWidth = 1.3;
    g.globalAlpha = 0.55;
    g.stroke();
    g.globalAlpha = 1;

    var wedge = Math.max(0.34, Math.min(track.distanceAu[epoch], 1) * 0.55);
    var f;
    var v;
    g.beginPath();
    for (f = 0; f <= 1.0001; f += 1 / 48) {
      v = slerp(spacecraftDir, earthDir, f);
      p = project(v[0] * wedge, v[1] * wedge, v[2] * wedge);
      if (f) {
        g.lineTo(p[0], p[1]);
      } else {
        g.moveTo(p[0], p[1]);
      }
    }
    g.strokeStyle = C.muted;
    g.lineWidth = 1.4;
    g.setLineDash([2, 3]);
    g.stroke();
    g.setLineDash([]);

    var middle = slerp(spacecraftDir, earthDir, 0.5);
    var labelPoint = project(
      middle[0] * wedge * 1.13,
      middle[1] * wedge * 1.13,
      middle[2] * wedge * 1.13
    );
    var label = "SolO–Earth " +
      track.earthAngleDeg[epoch].toFixed(0) + "°";
    g.font = "650 11px " + MONO;
    var labelWidth = g.measureText(label).width;
    g.fillStyle = C.surface;
    g.globalAlpha = 0.88;
    g.fillRect(labelPoint[0] - labelWidth / 2 - 5, labelPoint[1] - 9,
      labelWidth + 10, 17);
    g.globalAlpha = 1;
    drawText(g, label, labelPoint[0], labelPoint[1], C.muted,
      "650 11px " + MONO, "center", "middle");

    g.beginPath();
    g.arc(spacecraftPoint[0], spacecraftPoint[1], 6.5, 0, Math.PI * 2);
    g.strokeStyle = C.ink;
    g.lineWidth = 2;
    g.stroke();
    g.beginPath();
    g.arc(spacecraftPoint[0], spacecraftPoint[1], 2.2, 0, Math.PI * 2);
    g.fillStyle = C.ink;
    g.fill();

    drawText(g, "solar radius ×" + SUN_EXAGGERATION,
      view.w - 16, view.h - 20, C.faint, "10px " + MONO, "right");
  }

  function updateDeckReadout() {
    var epoch = state.epoch;
    if (!N) {
      el.deckReadout.textContent = "";
      return;
    }
    var latitude = track.b0Deg[epoch];
    var cells = [
      ["Epoch", fmtDate(track.t[epoch])],
      ["Distance", fmtNumber(track.distanceAu[epoch], 3) + " AU"],
      ["Latitude B0", fmtSigned(latitude, 2) + "°"],
      ["SolO–Earth", fmtNumber(track.earthAngleDeg[epoch], 1) + "°"],
      ["SolO–STEREO-A", fmtNumber(track.staAngleDeg[epoch], 1) + "°"],
      ["HRI pixel", fmtNumber(pixelKm(track.distanceAu[epoch]), 0) + " km"],
      [
        "Pole foreshortening",
        fmtNumber(Math.abs(Math.sin(latitude * Math.PI / 180)), 3)
      ]
    ];
    el.deckReadout.textContent = "";
    var k;
    var row;
    var strong;
    for (k = 0; k < cells.length; k += 1) {
      row = document.createElement("div");
      row.textContent = cells[k][0];
      strong = document.createElement("b");
      strong.textContent = cells[k][1];
      row.appendChild(strong);
      el.deckReadout.appendChild(row);
    }
    el.deckEpoch.textContent = fmtDate(track.t[epoch]);
  }

  /* The facts a chip is built from. Named once here because more than one
   * view wants them, and because which of them is the *reading* - the line
   * the chip leads with - differs from view to view: a view must never
   * repeat its own headline in the lines below it. */
  function tipWhen(item) {
    return fmtDateTime(item.t0) + " UTC";
  }

  function tipWhere(item) {
    return "B0 " + fmtSigned(item.hgltDeg, 1) + "° · " +
      fmtNumber(item.distanceAu, 2) + " AU";
  }

  /* How far past the limb a footprint reaches. Recorded per frame, so only
   * the products with a frame-footprint classifier carry one. */
  function tipReach(item) {
    return item.marginRsun === undefined
      ? ""
      : fmtNumber(item.marginRsun, 2) + " R☉ past the limb";
  }

  /* How much of a sequence sat beyond the latitude threshold. */
  function tipPolarWindow(item) {
    return item.polarDurationH === undefined
      ? ""
      : (item.complete ? "complete" : "crosses threshold") + " · " +
        fmtNumber(item.polarDurationH, 1) + " h polar";
  }

  /* One sequence, described the way every browser describes one: the reading
   * this view plots, the colour key with what the mark is, the identifier,
   * and the supporting lines the caller asked for. Empty lines drop out, so
   * a caller can list a fact that this product does not carry.
   */
  function tipFor(item, reading, lines) {
    return {
      value: reading,
      swatch: candidateColour(item),
      swatchShape: productShape(item.product),
      label: productLabel(item.product) + " · " + item.direction + "-pointing",
      id: item.id,
      lines: lines.filter(function (line) {
        return line;
      })
    };
  }

  /* ================================================= VIEW 2: VANTAGE PLANE */

  var planeShown;
  var planeContext = { population: true, future: true };
  var plane;
  var planeTip;

  var PLANE_MARGIN = { l: 62, r: 78, t: 54, b: 48 };
  var PLANE_X = [0.24, 1.06];
  var PLANE_Y = [-35, 35];
  var planeZoom = makeZoom(40);

  function planeFrame(view) {
    return {
      l: PLANE_MARGIN.l,
      t: PLANE_MARGIN.t,
      w: Math.max(10, view.w - PLANE_MARGIN.l - PLANE_MARGIN.r),
      h: Math.max(10, view.h - PLANE_MARGIN.t - PLANE_MARGIN.b)
    };
  }

  function drawPlane(view) {
    var g = view.ctx;
    var box = planeFrame(view);
    var xSpan = zoomSpan(planeZoom, PLANE_X[0], PLANE_X[1], "x");
    var ySpan = zoomSpan(planeZoom, PLANE_Y[0], PLANE_Y[1], "y");
    var x0 = xSpan[0];
    var x1 = xSpan[1];
    var y0 = ySpan[0];
    var y1 = ySpan[1];
    var xTicks = ticksFor(x0, x1, 8);
    var yTicks = ticksFor(y0, y1, 7);
    var k;
    var value;

    function px(v) {
      return box.l + (v - x0) / (x1 - x0) * box.w;
    }

    function py(v) {
      return box.t + box.h - (v - y0) / (y1 - y0) * box.h;
    }

    function inPlot(x, y) {
      return x >= box.l - 1 && x <= box.l + box.w + 1 &&
        y >= box.t - 1 && y <= box.t + box.h + 1;
    }

    g.clearRect(0, 0, view.w, view.h);

    /* Everything in data space is clipped to the plot rectangle, so a zoomed
       view cannot spill marks across its own axes. */
    g.save();
    g.beginPath();
    g.rect(box.l, box.t, box.w, box.h);
    g.clip();

    g.fillStyle = C.brass;
    g.globalAlpha = 0.075;
    g.fillRect(
      box.l,
      py(ECLIPTIC_LIMIT),
      box.w,
      py(-ECLIPTIC_LIMIT) - py(ECLIPTIC_LIMIT)
    );
    g.globalAlpha = 1;

    /* how high the mission still climbs after the inventory ends */
    if (planeContext.future && N) {
      var lastCandidate = 0;
      for (k = 0; k < sequences.length; k += 1) {
        if (sequences[k].t1 > lastCandidate) {
          lastCandidate = sequences[k].t1;
        }
      }
      var bins = 44;
      var highest = [];
      for (k = 0; k < bins; k += 1) {
        highest.push(0);
      }
      for (k = 0; k < N; k += 1) {
        if (track.t[k] < lastCandidate) {
          continue;
        }
        var bin = Math.floor(
          (track.distanceAu[k] - x0) / (x1 - x0) * bins
        );
        if (bin >= 0 && bin < bins) {
          highest[bin] = Math.max(highest[bin], Math.abs(track.b0Deg[k]));
        }
      }
      var binX = function (index) {
        return px(x0 + (index + 0.5) / bins * (x1 - x0));
      };
      var signs = [1, -1];
      var s;
      for (s = 0; s < signs.length; s += 1) {
        g.beginPath();
        var started = false;
        for (k = 0; k < bins; k += 1) {
          if (!highest[k]) {
            continue;
          }
          if (started) {
            g.lineTo(binX(k), py(signs[s] * highest[k]));
          } else {
            g.moveTo(binX(k), py(signs[s] * highest[k]));
            started = true;
          }
        }
        g.strokeStyle = C.ruleStrong;
        g.lineWidth = 1.4;
        g.setLineDash([5, 4]);
        g.globalAlpha = 0.95;
        g.stroke();
        g.setLineDash([]);
        g.globalAlpha = 1;
      }
      drawText(
        g,
        "where the mission still goes after " + fmtDate(lastCandidate),
        box.l + box.w - 6,
        box.t + 14,
        C.faint,
        "10px " + MONO,
        "right"
      );
    }

    /* grid — the rules are drawn under the clip, their labels in the
       gutters once it is lifted */
    g.lineWidth = 1;
    for (k = 0; k < yTicks.values.length; k += 1) {
      g.beginPath();
      g.moveTo(box.l, py(yTicks.values[k]));
      g.lineTo(box.l + box.w, py(yTicks.values[k]));
      g.strokeStyle = C.rule;
      g.stroke();
    }
    for (k = 0; k < xTicks.values.length; k += 1) {
      g.beginPath();
      g.moveTo(px(xTicks.values[k]), box.t);
      g.lineTo(px(xTicks.values[k]), box.t + box.h);
      g.strokeStyle = C.rule;
      g.globalAlpha = 0.7;
      g.stroke();
      g.globalAlpha = 1;
    }
    var limits = [ECLIPTIC_LIMIT, -ECLIPTIC_LIMIT];
    for (k = 0; k < limits.length; k += 1) {
      g.beginPath();
      g.moveTo(box.l, py(limits[k]));
      g.lineTo(box.l + box.w, py(limits[k]));
      g.strokeStyle = C.brass;
      g.lineWidth = 1.3;
      g.setLineDash([5, 3]);
      g.stroke();
      g.setLineDash([]);
    }
    if (ECLIPTIC_LIMIT > y0 && ECLIPTIC_LIMIT < y1) {
      var limitLabel = "±" + ECLIPTIC_LIMIT +
        "° — all an ecliptic observer ever gets";
      g.font = "10px " + MONO;
      var limitWidth = g.measureText(limitLabel).width;
      var limitX = box.l + box.w - limitWidth - 12;
      var limitY = py(ECLIPTIC_LIMIT) - 10;
      g.fillStyle = C.surface;
      g.globalAlpha = 0.93;
      g.fillRect(limitX - 6, limitY - 8, limitWidth + 12, 16);
      g.globalAlpha = 1;
      drawText(g, limitLabel, limitX, limitY, C.brass, "10px " + MONO,
        "left", "middle");
    }

    if (planeContext.population && population.distanceAu) {
      g.fillStyle = C.faint;
      g.globalAlpha = 0.3;
      for (k = 0; k < population.distanceAu.length; k += 1) {
        g.beginPath();
        g.arc(px(population.distanceAu[k]), py(population.b0Deg[k]), 1.5,
          0, Math.PI * 2);
        g.fill();
      }
      g.globalAlpha = 1;
    }

    view.hit = [];
    var marks = visibleSequences(planeShown);
    marks.sort(function (a, b) {
      return (a.product === "hrieuv" ? 1 : 0) - (b.product === "hrieuv" ? 1 : 0);
    });
    for (k = 0; k < marks.length; k += 1) {
      var item = marks[k];
      if (item.distanceAu === undefined || item.hgltDeg === undefined) {
        continue;
      }
      var mx = px(item.distanceAu);
      var my = py(item.hgltDeg);
      var radius = item.product === "hrieuv" ? 4 : 3;
      var filled = item.polarDurationH === undefined || Boolean(item.complete);
      markPath(g, productShape(item.product), mx, my, radius);
      if (filled) {
        g.fillStyle = candidateColour(item);
        g.globalAlpha = item.product === "hrieuv" ? 0.92 : 0.72;
        g.fill();
      } else {
        g.strokeStyle = candidateColour(item);
        g.lineWidth = 1.3;
        g.globalAlpha = 0.65;
        g.stroke();
      }
      g.globalAlpha = 1;
      if (item.product === "hrieuv" && filled) {
        g.lineWidth = 1;
        g.strokeStyle = C.surface;
        g.stroke();
      }
      if (view.hover === item.id && state.selected !== item.id) {
        g.beginPath();
        g.arc(mx, my, radius + 4, 0, Math.PI * 2);
        g.strokeStyle = C.ink;
        g.lineWidth = 1.1;
        g.globalAlpha = 0.7;
        g.stroke();
        g.globalAlpha = 1;
      }
      if (state.selected === item.id) {
        g.beginPath();
        g.arc(mx, my, radius + 5, 0, Math.PI * 2);
        g.strokeStyle = C.ink;
        g.lineWidth = 1.6;
        g.stroke();
      }
      /* A mark the clip hid is not clickable either. */
      if (inPlot(mx, my)) {
        view.hit.push({ x: mx, y: my, r: radius + 4, item: item });
      }
    }

    if (N) {
      g.beginPath();
      g.arc(px(track.distanceAu[state.epoch]), py(track.b0Deg[state.epoch]),
        5.5, 0, Math.PI * 2);
      g.strokeStyle = C.ink;
      g.lineWidth = 1.5;
      g.globalAlpha = 0.55;
      g.stroke();
      g.globalAlpha = 1;
    }

    g.restore();

    /* the two derived axes are labelled on the far edges */
    for (k = 0; k < yTicks.values.length; k += 1) {
      value = yTicks.values[k];
      drawText(g, fmtSigned(value, yTicks.digits) + "°", box.l - 8, py(value),
        C.faint, "10px " + MONO, "right", "middle");
      drawText(
        g,
        Math.abs(Math.sin(value * Math.PI / 180)).toFixed(2),
        box.l + box.w + 8,
        py(value),
        C.faint,
        "10px " + MONO,
        "left",
        "middle"
      );
    }
    for (k = 0; k < xTicks.values.length; k += 1) {
      value = xTicks.values[k];
      drawText(g, value.toFixed(xTicks.digits), px(value), box.t + box.h + 7,
        C.faint, "10px " + MONO, "center", "top");
      drawText(g, pixelKm(value).toFixed(0), px(value), box.t - 9,
        C.faint, "10px " + MONO, "center", "bottom");
    }

    drawText(g, "Heliocentric distance (AU)",
      box.l + box.w / 2, view.h - 9, C.muted,
      "11px " + MONO, "center");
    drawText(g, "HRI EUV pixel scale (km)",
      box.l + box.w / 2, 14, C.muted,
      "11px " + MONO, "center");
    g.save();
    g.translate(15, box.t + box.h / 2);
    g.rotate(-Math.PI / 2);
    drawText(g, "Heliographic latitude B0 (deg)", 0, 0, C.muted,
      "11px " + MONO, "center");
    g.restore();
    g.save();
    g.translate(view.w - 11, box.t + box.h / 2);
    g.rotate(Math.PI / 2);
    drawText(g, "pole foreshortening sin|B0|", 0, 0, C.muted,
      "11px " + MONO, "center");
    g.restore();
  }

  /* ================================================ VIEW 3: COVERAGE RIBBON */

  var ribbon;
  var ribbonTip;
  var ribbonHold = false;
  var ribbonPolarMarks = true;
  var ribbonStart = 0;
  var ribbonEnd = 0;
  var ribbonLanes = [];
  var ribbonZoom = makeZoom(500);
  ribbonZoom.locked = true;

  function buildRibbonLanes() {
    ribbonLanes = productList.map(function (spec) {
      return {
        key: spec.key,
        label: spec.label,
        items: sequences.filter(function (item) {
          return item.product === spec.key;
        })
      };
    });
  }

  function ribbonMargins() {
    return { l: 122, r: 22, t: 16, b: 28 };
  }

  function ribbonFrame(view) {
    var margin = ribbonMargins();
    return {
      l: margin.l,
      t: margin.t,
      w: Math.max(10, view.w - margin.l - margin.r),
      h: Math.max(10, view.h - margin.t - margin.b)
    };
  }

  /* Only time zooms. The lanes are a fixed list of products, so the vertical
     axis has nothing to magnify. */
  function ribbonRange() {
    return zoomSpan(ribbonZoom, ribbonStart, ribbonEnd, "x");
  }

  function drawRibbon(view) {
    var g = view.ctx;
    var margin = ribbonMargins();
    var box = ribbonFrame(view);
    var span = ribbonRange();
    var viewStart = span[0];
    var viewEnd = span[1];
    var bandHeight = 78;
    var laneHeight = ribbonLanes.length
      ? (view.h - margin.t - margin.b - bandHeight - 10) / ribbonLanes.length
      : 0;
    var k;

    function px(t) {
      return box.l + (t - viewStart) / (viewEnd - viewStart) * box.w;
    }

    function by(v) {
      return margin.t + bandHeight / 2 - v / 22 * (bandHeight / 2);
    }

    g.clearRect(0, 0, view.w, view.h);

    if (N) {
      g.save();
      g.beginPath();
      g.rect(margin.l, margin.t, view.w - margin.l - margin.r, bandHeight);
      g.clip();
      g.beginPath();
      g.moveTo(px(ribbonStart), by(0));
      for (k = 0; k < N; k += 1) {
        g.lineTo(px(track.t[k]), by(track.b0Deg[k]));
      }
      g.lineTo(px(ribbonEnd), by(0));
      g.closePath();
      g.fillStyle = C.faint;
      g.globalAlpha = 0.18;
      g.fill();
      g.globalAlpha = 1;
      g.beginPath();
      for (k = 0; k < N; k += 1) {
        if (k) {
          g.lineTo(px(track.t[k]), by(track.b0Deg[k]));
        } else {
          g.moveTo(px(track.t[k]), by(track.b0Deg[k]));
        }
      }
      g.strokeStyle = C.muted;
      g.lineWidth = 1.3;
      g.globalAlpha = 0.7;
      g.stroke();
      g.globalAlpha = 1;
      g.restore();
    }

    var limits = [ECLIPTIC_LIMIT, -ECLIPTIC_LIMIT];
    for (k = 0; k < limits.length; k += 1) {
      g.beginPath();
      g.moveTo(box.l, by(limits[k]));
      g.lineTo(box.l + box.w, by(limits[k]));
      g.strokeStyle = C.brass;
      g.lineWidth = 1;
      g.setLineDash([4, 3]);
      g.stroke();
      g.setLineDash([]);
    }
    drawText(g, "B0", margin.l - 8, by(0), C.muted, "10px " + MONO,
      "right", "middle");
    drawText(g, "+" + ECLIPTIC_LIMIT + "°", margin.l - 8,
      by(ECLIPTIC_LIMIT), C.brass, "9px " + MONO, "right", "middle");
    drawText(g, "−" + ECLIPTIC_LIMIT + "°", margin.l - 8,
      by(-ECLIPTIC_LIMIT), C.brass, "9px " + MONO, "right", "middle");

    view.hit = [];
    var laneIndex;
    /* The lane labels sit in the left gutter, so the bars are clipped to the
       plot: zoomed in, a bar that runs off the axis stops at it. */
    g.save();
    g.beginPath();
    g.rect(box.l, box.t, box.w, box.h);
    g.clip();
    for (laneIndex = 0; laneIndex < ribbonLanes.length; laneIndex += 1) {
      var lane = ribbonLanes[laneIndex];
      var y = margin.t + bandHeight + 10 + laneIndex * laneHeight;
      g.beginPath();
      g.moveTo(box.l, y + laneHeight - 1);
      g.lineTo(box.l + box.w, y + laneHeight - 1);
      g.strokeStyle = C.rule;
      g.lineWidth = 1;
      g.stroke();
      for (k = 0; k < lane.items.length; k += 1) {
        var item = lane.items[k];
        var barX0 = px(item.t0);
        var barX1 = Math.max(px(item.t1), barX0 + 1.6);
        var barHeight = Math.max(4, laneHeight - 7);
        if (barX1 < box.l - 2 || barX0 > box.l + box.w + 2) {
          continue;
        }
        /* A product the chips have turned off recedes rather than
           disappears: the lane stays where it was, so the five below it do
           not move under the reader while they compare. */
        var lit = !ribbonShown || ribbonShown[item.product];
        g.fillStyle = lit ? candidateColour(item) : C.muted;
        g.globalAlpha = lit
          ? (state.selected === item.id ? 1 : 0.78)
          : 0.16;
        g.fillRect(barX0, y + 3, barX1 - barX0, barHeight);
        g.globalAlpha = 1;
        if (!lit) {
          continue;
        }
        if (ribbonPolarMarks && item.pt0 !== undefined &&
            item.pt1 !== undefined) {
          var polarX0 = px(item.pt0);
          var polarX1 = Math.max(px(item.pt1), polarX0 + 1);
          g.fillStyle = C.ink;
          g.globalAlpha = 0.32;
          g.fillRect(polarX0, y + 3 + barHeight * 0.55,
            polarX1 - polarX0, barHeight * 0.45);
          g.globalAlpha = 1;
        }
        if (view.hover === item.id && state.selected !== item.id) {
          g.strokeStyle = C.ink;
          g.lineWidth = 1;
          g.globalAlpha = 0.7;
          g.strokeRect(barX0 - 1, y + 2, barX1 - barX0 + 2, barHeight + 2);
          g.globalAlpha = 1;
        }
        if (state.selected === item.id) {
          g.strokeStyle = C.ink;
          g.lineWidth = 1.6;
          g.strokeRect(barX0 - 1, y + 2, barX1 - barX0 + 2, barHeight + 2);
        }
        view.hit.push({
          x0: Math.max(box.l, barX0 - 2),
          x1: Math.min(box.l + box.w, barX1 + 2),
          y0: y,
          y1: y + laneHeight,
          item: item,
          lane: lane.label
        });
      }
    }

    var ticks = timeTicks(viewStart, viewEnd);
    for (k = 0; k < ticks.length; k += 1) {
      g.beginPath();
      g.moveTo(px(ticks[k].t), box.t);
      g.lineTo(px(ticks[k].t), box.t + box.h);
      g.strokeStyle = C.rule;
      g.globalAlpha = 0.8;
      g.stroke();
      g.globalAlpha = 1;
    }

    if (N) {
      var cursor = track.t[state.epoch];
      if (cursor >= viewStart && cursor <= viewEnd) {
        var cursorX = px(cursor);
        g.beginPath();
        g.moveTo(cursorX, box.t);
        g.lineTo(cursorX, box.t + box.h);
        g.strokeStyle = C.ink;
        g.lineWidth = 1.4;
        g.globalAlpha = 0.8;
        g.stroke();
        g.globalAlpha = 1;
      }
    }
    g.restore();

    for (laneIndex = 0; laneIndex < ribbonLanes.length; laneIndex += 1) {
      drawText(
        g,
        ribbonLanes[laneIndex].label,
        box.l - 8,
        margin.t + bandHeight + 10 + (laneIndex + 0.5) * laneHeight,
        C.muted,
        "10px " + MONO,
        "right",
        "middle"
      );
    }
    for (k = 0; k < ticks.length; k += 1) {
      drawText(g, ticks[k].label, px(ticks[k].t), box.t + box.h + 6, C.faint,
        "10px " + MONO, "center", "top");
    }
  }

  function updateRibbonReadout() {
    if (!N) {
      return;
    }
    var cursor = track.t[state.epoch];
    var counts = [];
    var total = 0;
    var k;
    var lane;
    var active;
    for (k = 0; k < ribbonLanes.length; k += 1) {
      lane = ribbonLanes[k];
      active = lane.items.filter(function (item) {
        return item.t0 <= cursor + DAY_MS && item.t1 >= cursor - DAY_MS;
      }).length;
      if (active) {
        counts.push([lane.label, String(active)]);
        total += active;
      }
    }
    el.ribbonReadout.textContent = "";
    var row = document.createElement("div");
    row.textContent = "Cursor";
    row.appendChild(document.createElement("b")).textContent =
      fmtDate(cursor);
    el.ribbonReadout.appendChild(row);
    if (!total) {
      row = document.createElement("div");
      row.textContent = "no polar sequence active within ±1 day";
      el.ribbonReadout.appendChild(row);
      return;
    }
    for (k = 0; k < counts.length; k += 1) {
      row = document.createElement("div");
      row.textContent = counts[k][0];
      row.appendChild(document.createElement("b")).textContent = counts[k][1];
      el.ribbonReadout.appendChild(row);
    }
  }

  /* ================================================ VIEW 4: FOOTPRINT ATLAS */

  var atlasShown;
  var ribbonShown;
  var atlasPole = "all";
  var atlas;
  var atlasTip;
  var atlasZoom = makeZoom(30);

  function atlasFrame(view) {
    return { l: 0, t: 0, w: Math.max(10, view.w), h: Math.max(10, view.h) };
  }

  function drawAtlas(view) {
    var g = view.ctx;
    /* The atlas is a map, so zooming is a literal magnification of it: the
       disk, the rings, and every footprint grow together and the small
       fields near a pole separate. */
    var restingR = Math.min(view.w, view.h) * 0.225;
    var halfW = view.w / 2 / restingR;
    var halfH = view.h / 2 / restingR;
    var xSpan = zoomSpan(atlasZoom, -halfW, halfW, "x");
    var ySpan = zoomSpan(atlasZoom, -halfH, halfH, "y");
    var R = view.w / (xSpan[1] - xSpan[0]);
    var k;

    function X(v) {
      return (v - xSpan[0]) * R;
    }

    function Y(v) {
      return view.h - (v - ySpan[0]) * R;
    }

    var cx = X(0);
    var cy = Y(0);

    g.clearRect(0, 0, view.w, view.h);

    var rings = [2, 1.5];
    for (k = 0; k < rings.length; k += 1) {
      g.beginPath();
      g.arc(cx, cy, rings[k] * R, 0, Math.PI * 2);
      g.strokeStyle = C.rule;
      g.lineWidth = 1;
      g.setLineDash([3, 4]);
      g.stroke();
      g.setLineDash([]);
      drawText(g, rings[k] + " R☉", cx, cy - rings[k] * R - 6, C.faint,
        "10px " + MONO, "center", "bottom");
    }

    var gradient = g.createRadialGradient(cx, cy, 0, cx, cy, R);
    gradient.addColorStop(0, C.sunk);
    gradient.addColorStop(1, C.rule);
    g.beginPath();
    g.arc(cx, cy, R, 0, Math.PI * 2);
    g.fillStyle = gradient;
    g.fill();
    g.strokeStyle = C.muted;
    g.lineWidth = 1.4;
    g.stroke();
    drawText(g, "N", cx, cy - R - 6, C.faint, "650 11px " + MONO,
      "center", "bottom");
    drawText(g, "S", cx, cy + R + 6, C.faint, "650 11px " + MONO,
      "center", "top");
    drawText(g, "solar disk, 1 R☉", cx, cy + 4, C.faint,
      "10px " + MONO, "center", "middle");

    view.hit = [];
    var drawn = 0;
    var marks = visibleSequences(atlasShown);

    /* Where every footprint lands, worked out once. The selected one is then
     * drawn last and over the top: a hundred HRI EUV fields of the same
     * colour overlap here, so the selection cannot be a heavier stroke of
     * that colour buried under thirty others - it has to be on top, and it
     * has to be a channel the neighbours are not using. The rest of the page
     * rings a selection in ink; so does this. */
    function placeFootprint(item) {
      if (item.distanceAu === undefined || item.crval1 === undefined) {
        return null;
      }
      var scale = item.distanceAu / R_SUN_AS;
      if (item.halfFovArcsec !== undefined) {
        var half = item.halfFovArcsec * scale;
        return {
          box: true,
          x: X(item.crval1 * scale - half),
          y: Y(item.crval2 * scale + half),
          w: 2 * half * R,
          h: 2 * half * R,
          item: item
        };
      }
      if (item.northEdgeArcsec !== undefined &&
          item.southEdgeArcsec !== undefined) {
        var lx = X(item.crval1 * scale);
        var topY = Y(item.northEdgeArcsec * scale);
        var bottomY = Y(item.southEdgeArcsec * scale);
        return {
          span: true,
          x: lx,
          y0: topY,
          y1: bottomY,
          cap: 5,
          item: item
        };
      }
      return null;
    }

    function strokeFootprint(spot) {
      if (spot.box) {
        g.strokeRect(spot.x, spot.y, spot.w, spot.h);
        return;
      }
      g.beginPath();
      g.moveTo(spot.x, spot.y0);
      g.lineTo(spot.x, spot.y1);
      g.moveTo(spot.x - spot.cap, spot.y0);
      g.lineTo(spot.x + spot.cap, spot.y0);
      g.moveTo(spot.x - spot.cap, spot.y1);
      g.lineTo(spot.x + spot.cap, spot.y1);
      g.stroke();
    }

    var chosen = null;
    for (k = 0; k < marks.length; k += 1) {
      var item = marks[k];
      if (atlasPole !== "all" && item.direction !== atlasPole) {
        continue;
      }
      var spot = placeFootprint(item);
      if (spot === null) {
        continue;
      }
      view.hit.push(spot.box ? spot : {
        box: true,
        x: spot.x - spot.cap - 2,
        y: Math.min(spot.y0, spot.y1),
        w: 2 * spot.cap + 4,
        h: Math.abs(spot.y1 - spot.y0),
        item: item
      });
      drawn += 1;
      if (state.selected === item.id) {
        chosen = spot;
        continue;
      }
      var hovered = view.hover === item.id;
      g.strokeStyle = candidateColour(item);
      g.lineWidth = hovered ? 1.6 : 1;
      /* Everything steps back once one field is held, so the held one has
         something to stand out from. */
      g.globalAlpha = hovered ? 0.85 : (state.selected ? 0.08 : 0.34);
      strokeFootprint(spot);
      g.globalAlpha = 1;
    }

    if (chosen !== null) {
      /* Four passes, outermost first: a halo in the page's own surface, so
         the edge reads light-dark-colour against any crowd of neighbours; a
         casing in the page's ink; the product colour on top so the field
         still says which product it is; and a wash inside so the field reads
         as an area rather than an outline. The neighbours have already
         stepped back to a trace, so this is the one field left standing. */
      if (chosen.box) {
        g.fillStyle = candidateColour(chosen.item);
        g.globalAlpha = 0.3;
        g.fillRect(chosen.x, chosen.y, chosen.w, chosen.h);
      }
      g.globalAlpha = 1;
      g.strokeStyle = C.surface;
      g.lineWidth = 8;
      strokeFootprint(chosen);
      g.strokeStyle = C.ink;
      g.lineWidth = 4.5;
      strokeFootprint(chosen);
      g.strokeStyle = candidateColour(chosen.item);
      g.lineWidth = 2.2;
      strokeFootprint(chosen);
    }

    drawText(g, "the criterion, drawn: a field clears the circle", 16, 20,
      C.muted, "11px " + MONO);
    drawText(g, "size shrinks with heliocentric distance", 16, 36,
      C.faint, "10px " + MONO);
    drawText(g, drawn + " fields drawn", view.w - 16, 20, C.faint,
      "10px " + MONO, "right");
  }

  function atlasPick(view, x, y) {
    var best = null;
    var bestArea = Infinity;
    var k;
    var hit;
    for (k = 0; k < view.hit.length; k += 1) {
      hit = view.hit[k];
      if (x >= hit.x && x <= hit.x + hit.w &&
          y >= hit.y && y <= hit.y + hit.h &&
          hit.w * hit.h < bestArea) {
        best = hit;
        bestArea = hit.w * hit.h;
      }
    }
    return best;
  }

  /* ----------------------------------------------------------------- dock */

  function dockStatRows(item) {
    var rows = [["Distance", fmtNumber(item.distanceAu, 3) + " AU"]];
    rows.push(["B0", fmtSigned(item.hgltDeg, 2) + "°"]);
    if (item.marginRsun !== undefined) {
      rows.push([
        "Margin",
        fmtNumber(item.marginRsun, 2) + " R☉ (" +
          fmtNumber(item.marginArcsec, 0) + "″ at 1 AU)"
      ]);
    }
    if (item.maxAbsLatitudeDeg !== undefined) {
      rows.push(["Max |B0|", fmtNumber(item.maxAbsLatitudeDeg, 2) + "°"]);
    }
    if (item.polarDurationH !== undefined) {
      rows.push([
        "Polar window",
        fmtNumber(item.polarDurationH, 1) + " h" +
          (item.complete ? ", complete" : ", crossing")
      ]);
    }
    rows.push(["Duration", fmtDuration(item.durationS)]);
    if (item.frames) {
      rows.push(["Frames", String(item.frames)]);
    }
    if (item.cadenceS) {
      rows.push(["Cadence", fmtNumber(item.cadenceS, 0) + " s"]);
    }
    if (item.soop) {
      rows.push(["SOOP", item.soop]);
    }
    return rows;
  }

  function updateDock() {
    var item = state.selected ? byId[state.selected] : null;
    if (!item) {
      el.dock.hidden = true;
      syncDockSpace();
      return;
    }
    el.dock.hidden = false;
    el.dockProduct.textContent = "";
    el.dockProduct.appendChild(
      productKeyNode(item.product, "dock__key", item.direction)
    );
    el.dockProduct.appendChild(
      document.createTextNode(productLabel(item.product))
    );
    el.dockTitle.textContent = item.id;
    el.dockMeta.textContent = item.start + " → " + item.end +
      " · " + item.direction + "-pointing" +
      (item.rank ? " · rank " + item.rank : "");

    el.dockStats.textContent = "";
    var rows = dockStatRows(item);
    var k;
    var wrap;
    var dt;
    var dd;
    for (k = 0; k < rows.length; k += 1) {
      wrap = document.createElement("div");
      dt = document.createElement("dt");
      dt.textContent = rows[k][0];
      dd = document.createElement("dd");
      dd.textContent = rows[k][1];
      wrap.appendChild(dt);
      wrap.appendChild(dd);
      el.dockStats.appendChild(wrap);
    }

    el.dockOpen.textContent = isServed
      ? "Open in JHelioviewer"
      : "Download .jhv";
    el.dockPolar.hidden = !item.polarState;
    var href = browserHref(item);
    el.dockBrowser.hidden = !href;
    if (href) {
      el.dockBrowser.href = href;
      el.dockBrowser.textContent = "Open in EUI sequence browser";
    }

    /* Measured last: how many rows the readings and the actions wrap onto is
       what decides the height the page has to reserve. */
    syncDockSpace();
  }

  /* ---------------------------------------------------------------- stats */

  function overlapCount() {
    var hri = sequences.filter(function (item) {
      return item.product === "hrieuv";
    });
    var fsi = sequences.filter(function (item) {
      return item.product === "fsi174" || item.product === "fsi304";
    });
    var overlapping = 0;
    var k;
    var j;
    for (k = 0; k < hri.length; k += 1) {
      for (j = 0; j < fsi.length; j += 1) {
        if (hri[k].t0 <= fsi[j].t1 && fsi[j].t0 <= hri[k].t1) {
          overlapping += 1;
          break;
        }
      }
    }
    return { overlapping: overlapping, total: hri.length };
  }

  function fillStats() {
    var overlap = overlapCount();
    el.statOverlap.textContent = overlap.total
      ? overlap.overlapping + " of " + overlap.total
      : "—";
    var coverage = payload.coverage || {};
    /* The same reading, in the same shape, as the sequence browser's own
       coverage tile: the years the inventory spans. */
    el.statSpan.textContent = coverage.start && coverage.end
      ? String(coverage.start).slice(0, 4) + "–" +
        String(coverage.end).slice(0, 4)
      : "—";
  }

  /* ---------------------------------------------------- view size and zoom */

  var viewByKey = {};
  var expandedKey = null;
  var deckHome = { zoom: 1.12 };

  function zoomLabel(value) {
    return (value >= 9.95 ? value.toFixed(0) : value.toFixed(1)) + "×";
  }

  function updateZoomReadouts() {
    var deckFactor = camera.zoom / deckHome.zoom;
    var rows = [
      [
        el.deckZoom,
        el.deckReset,
        deckFactor,
        Math.abs(deckFactor - 1) > 0.005 ||
          camera.panX !== 0 || camera.panY !== 0
      ],
      [el.planeZoom, el.planeReset, planeZoom.k, planeZoom.k > 1],
      [el.ribbonZoomOut, el.ribbonReset, ribbonZoom.k, ribbonZoom.k > 1],
      [el.atlasZoom, el.atlasReset, atlasZoom.k, atlasZoom.k > 1]
    ];
    var k;
    for (k = 0; k < rows.length; k += 1) {
      if (rows[k][0]) {
        rows[k][0].textContent = zoomLabel(rows[k][2]);
      }
      if (rows[k][1]) {
        rows[k][1].disabled = !rows[k][3];
      }
    }
  }

  var ZOOM_STEP = 1.6;

  function stepViewZoom(key, factor) {
    if (key === "deck") {
      camera.zoom = Math.max(
        DECK_ZOOM_MIN,
        Math.min(DECK_ZOOM_MAX, camera.zoom * factor)
      );
    } else if (key === "plane") {
      zoomAt(planeZoom, factor, 0.5, 0.5);
    } else if (key === "ribbon") {
      zoomAt(ribbonZoom, factor, 0.5, 0.5);
    } else if (key === "atlas") {
      zoomAt(atlasZoom, factor, 0.5, 0.5);
    }
    if (viewByKey[key]) {
      viewByKey[key].draw();
    }
    updateZoomReadouts();
  }

  function resetViewZoom(key) {
    if (key === "deck") {
      camera.zoom = deckHome.zoom;
      camera.panX = 0;
      camera.panY = 0;
    } else if (key === "plane") {
      zoomReset(planeZoom);
    } else if (key === "ribbon") {
      zoomReset(ribbonZoom);
    } else if (key === "atlas") {
      zoomReset(atlasZoom);
    }
    if (viewByKey[key]) {
      viewByKey[key].draw();
    }
    updateZoomReadouts();
  }

  /* Full screen takes the whole document, not the section: the section is
   * laid over it by class. Taking only the section would leave the selection
   * dock and the toast outside the fullscreen element, where a browser does
   * not render them at all. When the API is unavailable or refused, the same
   * class still fills the window, so the control always does something. */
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

  /* The dock is fixed to the bottom of the window, so the page reserves
   * exactly the room it takes - none at all while nothing is selected, and
   * the taller measurement once it has wrapped onto two rows on a narrow
   * window. An expanded view then stops above it rather than drawing
   * underneath it. The measurement is the same one EUI Sequence Web makes,
   * because the two pages carry the same dock. */
  function syncDockSpace() {
    var space = el.dock.hidden ? 0 : el.dock.offsetHeight;
    document.documentElement.style.setProperty("--dock-space", space + "px");
  }

  function setExpanded(key) {
    var previous = expandedKey;
    expandedKey = key || null;
    Array.prototype.forEach.call(
      document.querySelectorAll("[data-expand]"),
      function (button) {
        var on = button.getAttribute("data-expand") === expandedKey;
        button.setAttribute("aria-pressed", on ? "true" : "false");
        button.textContent = on ? "Exit full screen" : "Full screen";
      }
    );
    Array.prototype.forEach.call(
      document.querySelectorAll(".view"),
      function (section) {
        var on = section.getAttribute("data-view") === expandedKey;
        var stage = section.querySelector(".stage");
        var hint = section.querySelector(".controls__hint");
        section.classList[on ? "add" : "remove"]("view--expanded");
        if (hint) {
          if (!hint.hasAttribute("data-hint-rest")) {
            hint.setAttribute("data-hint-rest", hint.textContent);
          }
          hint.textContent = on
            ? hint.getAttribute("data-hint-full") ||
              hint.getAttribute("data-hint-rest")
            : hint.getAttribute("data-hint-rest");
        }
        if (stage && on) {
          stage.setAttribute("data-fill", "");
        } else if (stage) {
          stage.removeAttribute("data-fill");
        }
      }
    );
    document.documentElement.classList[expandedKey ? "add" : "remove"](
      "is-expanded"
    );
    syncDockSpace();
    requestFullscreen(Boolean(expandedKey));
    window.requestAnimationFrame(function () {
      if (viewByKey[expandedKey]) {
        viewByKey[expandedKey].resize();
      }
      if (previous && viewByKey[previous]) {
        viewByKey[previous].resize();
      }
    });
  }

  /* ----------------------------------------------------------------- init */

  function redrawAll() {
    deck.draw();
    plane.draw();
    ribbon.draw();
    atlas.draw();
  }

  function select(id) {
    setState({
      selected: id,
      epoch: id && byId[id] ? byId[id].i : state.epoch
    });
    if (id && window.history && window.history.replaceState) {
      window.history.replaceState(null, "", "#" + id);
    }
  }

  function initBounds() {
    var minStart = Infinity;
    var maxEnd = -Infinity;
    var k;
    for (k = 0; k < sequences.length; k += 1) {
      if (sequences[k].t0 < minStart) {
        minStart = sequences[k].t0;
      }
      if (sequences[k].t1 > maxEnd) {
        maxEnd = sequences[k].t1;
      }
    }
    if (!isFinite(minStart)) {
      minStart = N ? track.t[0] : Date.UTC(2021, 0, 1);
      maxEnd = N ? track.t[N - 1] : Date.UTC(2026, 0, 1);
    }
    observedStart = minStart;
    observedEnd = maxEnd;
    var pad = (maxEnd - minStart) * 0.02;
    ribbonStart = minStart - pad;
    ribbonEnd = maxEnd + pad;
  }

  initTheme();
  readTokens();
  initBounds();
  buildRibbonLanes();
  setupTransportNotice();
  fillStats();

  deckShown = buildChips(
    "deck-products",
    productList.map(function (spec) {
      return spec.key;
    }),
    DECK_DEFAULT,
    function () {
      deck.draw();
    }
  );
  planeShown = buildChips(
    "plane-products",
    productList.map(function (spec) {
      return spec.key;
    }),
    DECK_DEFAULT,
    function () {
      plane.draw();
    }
  );
  atlasShown = buildChips(
    "atlas-products",
    ATLAS_PRODUCTS,
    { hrieuv: true },
    function () {
      atlas.draw();
    }
  );
  /* The ribbon shows every product by default: what it is *for* is what else
     was observing at the same time. Its lanes stay whatever the chips say,
     because a lane that vanished would move the five below it. */
  ribbonShown = buildChips(
    "ribbon-products",
    productList.map(function (spec) {
      return spec.key;
    }),
    RIBBON_DEFAULT,
    function () {
      ribbon.draw();
    }
  );

  deck = setupCanvas("deck", drawDeck);
  deckTip = makeTip("deck-tip", deck.canvas);
  plane = setupCanvas("plane", drawPlane);
  planeTip = makeTip("plane-tip", plane.canvas);
  ribbon = setupCanvas("ribbon", drawRibbon);
  ribbonTip = makeTip("ribbon-tip", ribbon.canvas);
  atlas = setupCanvas("atlas", drawAtlas);
  atlasTip = makeTip("atlas-tip", atlas.canvas);

  viewByKey = {
    deck: deck,
    plane: plane,
    ribbon: ribbon,
    atlas: atlas
  };

  /* Zooming is wired before the hover handlers below, so a drag is known to
     be a pan before the same pointer event is read as a hover. */
  attachZoom(plane, planeZoom, planeFrame, function (at) {
    return nearestHit(plane.hit, at.x, at.y);
  }, function () {
    plane.draw();
    updateZoomReadouts();
  });
  attachZoom(ribbon, ribbonZoom, ribbonFrame, function (at) {
    return ribbonHit(at);
  }, function () {
    ribbon.draw();
    updateZoomReadouts();
  });
  attachZoom(atlas, atlasZoom, atlasFrame, function (at) {
    return atlasPick(atlas, at.x, at.y);
  }, function () {
    atlas.draw();
    updateZoomReadouts();
  });

  Array.prototype.forEach.call(
    document.querySelectorAll("[data-expand]"),
    function (button) {
      button.addEventListener("click", function () {
        var key = button.getAttribute("data-expand");
        setExpanded(expandedKey === key ? null : key);
      });
    }
  );

  Array.prototype.forEach.call(
    document.querySelectorAll("[data-zoom-reset]"),
    function (button) {
      button.addEventListener("click", function () {
        resetViewZoom(button.getAttribute("data-zoom-reset"));
      });
    }
  );

  Array.prototype.forEach.call(
    document.querySelectorAll("[data-zoom-step]"),
    function (button) {
      button.addEventListener("click", function () {
        var parts = button.getAttribute("data-zoom-step").split(":");
        stepViewZoom(parts[0], parts[1] === "out" ? 1 / ZOOM_STEP : ZOOM_STEP);
      });
    }
  );

  document.addEventListener("fullscreenchange", function () {
    if (!document.fullscreenElement && expandedKey) {
      setExpanded(null);
    }
  });

  if (N) {
    el.deckSlider.max = String(N - 1);
  } else {
    el.deckSlider.disabled = true;
  }

  onChange(function () {
    el.deckSlider.value = String(state.epoch);
    redrawAll();
    updateDeckReadout();
    updateRibbonReadout();
    updateDock();
  });

  /* ------------------------------------------------------- deck controls */

  (function deckInteraction() {
    var canvas = deck.canvas;
    var drag = null;

    /* Keep the scene reachable: the camera can be pushed off centre to bring
       one arc of the orbit into the middle of the view, but not so far that
       nothing is left on the canvas. */
    function clampPan() {
      camera.panX = Math.max(-deck.w * 0.75,
        Math.min(deck.w * 0.75, camera.panX));
      camera.panY = Math.max(-deck.h * 0.75,
        Math.min(deck.h * 0.75, camera.panY));
    }

    canvas.addEventListener("pointerdown", function (event) {
      drag = {
        x: event.clientX,
        y: event.clientY,
        az: camera.az,
        el: camera.el,
        panX: camera.panX,
        panY: camera.panY,
        pan: event.shiftKey || event.button === 1,
        moved: 0
      };
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener("pointermove", function (event) {
      var at = pointerPosition(canvas, event);
      if (drag) {
        var dx = event.clientX - drag.x;
        var dy = event.clientY - drag.y;
        drag.moved = Math.max(drag.moved, Math.hypot(dx, dy));
        if (drag.pan) {
          camera.panX = drag.panX + dx;
          camera.panY = drag.panY + dy;
          clampPan();
          canvas.style.cursor = "grabbing";
          deck.draw();
          updateZoomReadouts();
          return;
        }
        camera.az = drag.az - dx * 0.008;
        camera.el = Math.max(-1.45, Math.min(1.45, drag.el + dy * 0.006));
        deck.draw();
        return;
      }
      var hit = nearestHit(deck.hit, at.x, at.y);
      setHover(deck, hit ? hit.item.id : null);
      if (hit) {
        deckTip.show(at.x, at.y, tipFor(hit.item, tipWhere(hit.item), [
          tipWhen(hit.item),
          tipReach(hit.item),
          tipPolarWindow(hit.item)
        ]));
        canvas.style.cursor = "pointer";
      } else {
        deckTip.hide();
        canvas.style.cursor = event.shiftKey ? "move" : "grab";
      }
    });
    canvas.addEventListener("pointerup", function (event) {
      var at = pointerPosition(canvas, event);
      if (drag && !drag.pan && drag.moved < 4) {
        var hit = nearestHit(deck.hit, at.x, at.y);
        if (hit) {
          select(hit.item.id);
        }
      }
      drag = null;
    });
    canvas.addEventListener("pointerleave", function () {
      deckTip.hide();
      setHover(deck, null);
    });
    canvas.addEventListener("wheel", function (event) {
      var at;
      var centre;
      var before = camera.zoom;
      var factor;
      if (!wheelZooms(deck, event)) {
        return;
      }
      at = pointerPosition(canvas, event);
      centre = deckCentre(deck);
      event.preventDefault();
      camera.zoom = Math.max(
        DECK_ZOOM_MIN,
        Math.min(DECK_ZOOM_MAX,
          before * (event.deltaY > 0 ? 1 / 1.12 : 1.12))
      );
      factor = camera.zoom / before;
      if (factor === 1) {
        return;
      }
      /* A screen offset from the centre scales exactly with the zoom, so
         holding the point under the pointer still is one subtraction. */
      camera.panX += (at.x - centre.x) * (1 - factor);
      camera.panY += (at.y - centre.y) * (1 - factor);
      clampPan();
      deck.draw();
      updateZoomReadouts();
    }, { passive: false });
    canvas.addEventListener("dblclick", function (event) {
      var at = pointerPosition(canvas, event);
      if (nearestHit(deck.hit, at.x, at.y)) {
        return;
      }
      resetViewZoom("deck");
    });
  }());

  Array.prototype.forEach.call(
    document.querySelectorAll("[data-cam]"),
    function (button) {
      button.addEventListener("click", function () {
        Array.prototype.forEach.call(
          document.querySelectorAll("[data-cam]"),
          function (other) {
            other.setAttribute(
              "aria-pressed",
              other === button ? "true" : "false"
            );
          }
        );
        var mode = button.getAttribute("data-cam");
        if (mode === "oblique") {
          camera.az = -1.05;
          camera.el = 0.42;
          camera.zoom = 1.12;
        } else if (mode === "edge") {
          camera.az = -0.6;
          camera.el = 0.02;
          camera.zoom = 1.12;
        } else {
          /* Top-down: the scene is as tall as it is wide, so it has to be
             pulled back to stay inside a canvas that is wider than it is
             high. */
          camera.az = -1.57;
          camera.el = 1.44;
          camera.zoom = 0.78;
        }
        /* A preset is a fresh vantage: it is the resting zoom the reset
           control returns to, and it recentres the scene. */
        deckHome.zoom = camera.zoom;
        camera.panX = 0;
        camera.panY = 0;
        deck.draw();
        updateZoomReadouts();
      });
    }
  );

  el.deckSlider.addEventListener("input", function () {
    setState({ epoch: Number(el.deckSlider.value) });
  });

  /* ------------------------------------------------------ plane controls */

  plane.canvas.addEventListener("pointermove", function (event) {
    var at = pointerPosition(plane.canvas, event);
    var hit = plane.dragging
      ? null
      : nearestHit(plane.hit, at.x, at.y);
    setHover(plane, hit ? hit.item.id : null);
    plane.canvas.style.cursor = panCursor(plane, hit);
    if (hit) {
      var tip = tipFor(hit.item, tipWhere(hit.item), [
        tipWhen(hit.item),
        tipReach(hit.item),
        tipPolarWindow(hit.item)
      ]);
      if (hit.item.product === "hrieuv") {
        tip.lines.push(
          fmtNumber(pixelKm(hit.item.distanceAu), 0) + " km per pixel"
        );
      }
      planeTip.show(at.x, at.y, tip);
    } else {
      planeTip.hide();
    }
  });
  plane.canvas.addEventListener("pointerleave", function () {
    planeTip.hide();
    setHover(plane, null);
  });
  plane.canvas.addEventListener("click", function (event) {
    var at = pointerPosition(plane.canvas, event);
    if (plane.panned) {
      plane.panned = false;
      return;
    }
    var hit = nearestHit(plane.hit, at.x, at.y);
    if (hit) {
      select(hit.item.id);
    }
  });

  Array.prototype.forEach.call(
    document.querySelectorAll("[data-plane-ctx]"),
    function (button) {
      button.addEventListener("click", function () {
        var key = button.getAttribute("data-plane-ctx");
        var next = button.getAttribute("aria-pressed") !== "true";
        button.setAttribute("aria-pressed", next ? "true" : "false");
        planeContext[key] = next;
        plane.draw();
      });
    }
  );

  /* ----------------------------------------------------- ribbon controls */

  function ribbonHit(at) {
    var k;
    for (k = 0; k < ribbon.hit.length; k += 1) {
      var hit = ribbon.hit[k];
      if (at.x >= hit.x0 && at.x <= hit.x1 &&
          at.y >= hit.y0 && at.y <= hit.y1) {
        return hit;
      }
    }
    return null;
  }

  function ribbonTime(at) {
    var box = ribbonFrame(ribbon);
    var span = ribbonRange();
    return span[0] + (at.x - box.l) / box.w * (span[1] - span[0]);
  }

  ribbon.canvas.addEventListener("pointermove", function (event) {
    var at = pointerPosition(ribbon.canvas, event);
    var hit = ribbon.dragging ? null : ribbonHit(at);
    setHover(ribbon, hit ? hit.item.id : null);
    if (hit) {
      /* The ribbon plots time, so the span is the reading, and the lane
       * the sequence was found in replaces the shared product label. */
      var tip = tipFor(hit.item, fmtDuration(hit.item.durationS), [
        fmtDateTime(hit.item.t0) + " → " + fmtDateTime(hit.item.t1),
        tipWhere(hit.item),
        tipReach(hit.item),
        tipPolarWindow(hit.item)
      ]);
      tip.label = hit.lane + " · " + hit.item.direction;
      ribbonTip.show(at.x, at.y, tip);
      ribbon.canvas.style.cursor = "pointer";
    } else {
      ribbonTip.hide();
      ribbon.canvas.style.cursor = ribbon.dragging ? "grabbing" : "crosshair";
    }
    if (!ribbonHold && !ribbon.dragging && N) {
      var t = ribbonTime(at);
      if (t > ribbonStart && t < ribbonEnd) {
        setState({ epoch: indexAt(t) });
      }
    }
  });
  ribbon.canvas.addEventListener("pointerleave", function () {
    ribbonTip.hide();
    setHover(ribbon, null);
  });
  ribbon.canvas.addEventListener("click", function (event) {
    var at = pointerPosition(ribbon.canvas, event);
    if (ribbon.panned) {
      ribbon.panned = false;
      return;
    }
    var hit = ribbonHit(at);
    if (hit) {
      select(hit.item.id);
      return;
    }
    if (N) {
      var t = ribbonTime(at);
      if (t > ribbonStart && t < ribbonEnd) {
        setState({ epoch: indexAt(t) });
      }
    }
  });

  el.ribbonHold.addEventListener("click", function () {
    ribbonHold = el.ribbonHold.getAttribute("aria-pressed") !== "true";
    el.ribbonHold.setAttribute("aria-pressed", ribbonHold ? "true" : "false");
  });
  el.ribbonPolar.addEventListener("click", function () {
    ribbonPolarMarks = el.ribbonPolar.getAttribute("aria-pressed") !== "true";
    el.ribbonPolar.setAttribute(
      "aria-pressed",
      ribbonPolarMarks ? "true" : "false"
    );
    ribbon.draw();
  });

  /* ------------------------------------------------------ atlas controls */

  atlas.canvas.addEventListener("pointermove", function (event) {
    var at = pointerPosition(atlas.canvas, event);
    var hit = atlas.dragging ? null : atlasPick(atlas, at.x, at.y);
    setHover(atlas, hit ? hit.item.id : null);
    atlas.canvas.style.cursor = panCursor(atlas, hit);
    if (hit) {
      var reach = tipReach(hit.item);
      atlasTip.show(at.x, at.y, tipFor(
        hit.item,
        reach || tipWhere(hit.item),
        [
          tipWhen(hit.item),
          reach ? tipWhere(hit.item) : "",
          tipPolarWindow(hit.item)
        ]
      ));
    } else {
      atlasTip.hide();
    }
  });
  atlas.canvas.addEventListener("pointerleave", function () {
    atlasTip.hide();
    setHover(atlas, null);
  });
  atlas.canvas.addEventListener("click", function (event) {
    var at = pointerPosition(atlas.canvas, event);
    if (atlas.panned) {
      atlas.panned = false;
      return;
    }
    var hit = atlasPick(atlas, at.x, at.y);
    if (hit) {
      select(hit.item.id);
    }
  });

  Array.prototype.forEach.call(
    document.querySelectorAll("[data-atlas-pole]"),
    function (button) {
      button.addEventListener("click", function () {
        Array.prototype.forEach.call(
          document.querySelectorAll("[data-atlas-pole]"),
          function (other) {
            other.setAttribute(
              "aria-pressed",
              other === button ? "true" : "false"
            );
          }
        );
        atlasPole = button.getAttribute("data-atlas-pole");
        atlas.draw();
      });
    }
  );

  /* -------------------------------------------------------- page controls */

  el.themeToggle.addEventListener("click", function () {
    var current = document.documentElement.getAttribute("data-theme");
    applyTheme(current === "dark" ? "light" : "dark");
    readTokens();
    repaintProductKeys();
    redrawAll();
  });

  el.helpToggle.addEventListener("click", function () {
    var open = el.helpPanel.hidden;
    el.helpPanel.hidden = !open;
    el.helpToggle.setAttribute("aria-expanded", open ? "true" : "false");
  });

  if (el.copyServeCommand) {
    el.copyServeCommand.addEventListener("click", function () {
      var text = el.serveCommand.textContent;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () {
          toast("Command copied.");
        }, function () {
          toast("Could not copy the command.", "warn");
        });
        return;
      }
      toast("Copy the command manually: " + text, "warn");
    });
  }

  el.dockOpen.addEventListener("click", function () {
    if (state.selected) {
      openState(byId[state.selected], "full");
    }
  });
  el.dockPolar.addEventListener("click", function () {
    if (state.selected) {
      openState(byId[state.selected], "polar");
    }
  });
  el.dockCopy.addEventListener("click", function () {
    if (!state.selected) {
      return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(state.selected).then(function () {
        toast("Sequence ID copied.");
      }, function () {
        toast("Could not copy the sequence ID.", "warn");
      });
      return;
    }
    toast("Sequence ID: " + state.selected);
  });
  el.dockClose.addEventListener("click", function () {
    setState({ selected: null });
    if (window.history && window.history.replaceState) {
      window.history.replaceState(null, "", window.location.pathname);
    }
  });

  document.addEventListener("keydown", function (event) {
    if (event.key !== "Escape") {
      return;
    }
    /* Leaving full screen comes first: a browser that handles Escape itself
       has already exited, and this keeps the two paths in step. */
    if (expandedKey) {
      setExpanded(null);
      return;
    }
    if (state.selected) {
      setState({ selected: null });
    }
  });

  window.addEventListener("beforeunload", function () {
    if (connector && connector.connection) {
      connector.unregister();
    }
  });

  window.addEventListener("resize", syncDockSpace);

  updateZoomReadouts();
  /* pollHub reschedules itself; scheduleHubPoll owns the cadence. */
  pollHub();
  if (el.hub) {
    el.hub.addEventListener("click", recheckHub);
    el.hub.addEventListener("keydown", function (event) {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        recheckHub();
      }
    });
  }

  var deepLink = window.location.hash.replace(/^#/, "");
  var startEpoch = payload.defaultEpoch !== null &&
    payload.defaultEpoch !== undefined
    ? indexAt(payload.defaultEpoch)
    : 0;
  if (deepLink && byId[deepLink]) {
    select(deepLink);
  } else {
    setState({ epoch: startEpoch });
  }
}());
