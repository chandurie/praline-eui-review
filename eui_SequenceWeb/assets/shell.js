/* Shared navigation behavior for PRALINE sequence browsers.
 *
 * Three independent jobs, deliberately separated:
 *
 *   1. Link injection. The canonical list of browsers lives here, in the one
 *      asset every page loads, so a new bundle is added once rather than in
 *      every template. Injection is *additive*: a browser a page already links
 *      itself is skipped, so each template's own markup always wins and
 *      nothing is duplicated or reordered. The whole pass is wrapped, so a
 *      failure leaves the nav exactly as the template rendered it - the worst
 *      case is a missing link, never broken navigation.
 *
 *   2. Section marking. Both pages are long enough that the section links in
 *      the strip are how a reader moves around them, so the strip says which
 *      section is on the screen. It is additive in the same sense as the
 *      links: without it, or without IntersectionObserver, every link still
 *      works, simply unmarked.
 *
 *   3. Port rewriting. Only meaningful when the page is served over HTTP from
 *      loopback, so that part stays gated. All bundles are served from one
 *      results-root server on port 8000.
 */
(function () {
  "use strict";

  /* One label per browser, used wherever that browser is offered.
   *
   * Each label says what the page holds, not which project goal produced it,
   * Compatibility redirect bundles are intentionally absent from this list.
   */
  var BROWSERS = [
    {
      path: "eui_SequenceWeb/index.html",
      label: "EUI sequences and polar candidates"
    },
    { path: "eui_PolarVantageWeb/index.html", label: "Polar vantage" }
  ];

  var SHARED_ROOT_RE =
    /\/(?:hrieuv_PolarSequenceWeb|hrilya_PolarSequenceWeb|fsi_PolarSequenceWeb|eui_PolarVantageWeb|eui_SequenceWeb)\//;

  var loopbackHosts = ["127.0.0.1", "localhost", "::1"];
  var isServedLocally = window.location.protocol === "http:" &&
    loopbackHosts.indexOf(window.location.hostname) !== -1;
  var sharedRoot = SHARED_ROOT_RE.test(window.location.pathname);

  function bundleOf(sitePath) {
    return String(sitePath).replace(/^\/+/, "").split("/")[0];
  }

  /* The bundle directory this page is being viewed from, or "". */
  function currentBundle() {
    var match = SHARED_ROOT_RE.exec(window.location.pathname);
    return match ? match[0].replace(/\//g, "") : "";
  }

  /* True when the nav already offers this browser, however it was written. */
  function alreadyLinked(group, sitePath) {
    var bundle = bundleOf(sitePath);
    var links = group.querySelectorAll("a");
    for (var i = 0; i < links.length; i += 1) {
      var declared = links[i].getAttribute("data-site-path") || "";
      var href = links[i].getAttribute("href") || "";
      if (declared && bundleOf(declared) === bundle) {
        return true;
      }
      if (href.indexOf(bundle + "/") !== -1) {
        return true;
      }
      if (
        links[i].getAttribute("aria-current") === "page" &&
        bundle === currentBundle()
      ) {
        return true;
      }
    }
    return false;
  }

  function injectBrowserLinks() {
    var group = document.querySelector(".product-nav__group");
    if (!group) {
      return;
    }
    var here = currentBundle();
    BROWSERS.forEach(function (browser) {
      if (alreadyLinked(group, browser.path)) {
        return;
      }
      var link = document.createElement("a");
      link.className = "product-nav__link";
      var bundle = bundleOf(browser.path);
      if (bundle === here) {
        link.href = "./";
        link.setAttribute("aria-current", "page");
      } else {
        link.href = "../" + browser.path;
        link.setAttribute("data-site-path", browser.path);
      }
      link.textContent = browser.label;
      group.appendChild(link);
    });
  }

  /* Where the bundles are mounted, which is not necessarily the site root.
   *
   * A data-site-path is written relative to the directory holding every
   * bundle, so turning one into a URL means re-attaching whatever precedes
   * the current bundle in the path. Assuming "/" instead is correct only when
   * the bundles sit at the root of their origin, and silently wrong the
   * moment they are served one level down - a project page, a shared
   * institutional server, or a local preview of the publish tree - where it
   * drops the prefix and sends every cross-bundle link to a 404. */
  function mountPrefix() {
    var match = SHARED_ROOT_RE.exec(window.location.pathname);
    return match ? window.location.pathname.slice(0, match.index) : "";
  }

  function rewriteServedLinks() {
    var prefix = mountPrefix();
    document.querySelectorAll("[data-site-path]").forEach(function (link) {
      var sitePath = link.getAttribute("data-site-path");
      if (!sitePath || sitePath.indexOf("..") !== -1) {
        return;
      }
      var target = new URL(window.location.href);
      if (!sharedRoot) {
        target.port = "8000";
      }
      target.pathname = prefix + "/" + sitePath.replace(/^\/+/, "");
      target.search = link.getAttribute("data-site-query") || "";
      target.hash = "";
      link.href = target.href;
    });
  }

  /* The section link for whichever section is currently under the strip.
   *
   * The viewport is shrunk to a band just below the navigation strip, so the
   * marked link is the section a reader is actually looking at rather than
   * the one that happens to touch the bottom of the window. The first
   * intersecting section in document order wins, which keeps the mark from
   * jumping backwards while a tall section scrolls past. */
  function markReadSection() {
    var links = document.querySelectorAll('.product-nav__sections a[href^="#"]');
    if (!links.length || typeof window.IntersectionObserver !== "function") {
      return;
    }
    var linkFor = {};
    var sections = [];
    Array.prototype.forEach.call(links, function (link) {
      var id = (link.getAttribute("href") || "").slice(1);
      var section = id ? document.getElementById(id) : null;
      if (!section || linkFor[id]) {
        return;
      }
      linkFor[id] = link;
      sections.push(section);
    });
    if (!sections.length) {
      return;
    }
    var onScreen = {};
    var observer = new window.IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        onScreen[entry.target.id] = entry.isIntersecting;
      });
      var active = "";
      sections.forEach(function (section) {
        if (!active && onScreen[section.id]) {
          active = section.id;
        }
      });
      Array.prototype.forEach.call(links, function (link) {
        var id = (link.getAttribute("href") || "").slice(1);
        if (active && id === active) {
          link.setAttribute("data-active", "true");
        } else {
          link.removeAttribute("data-active");
        }
      });
    }, { rootMargin: "-15% 0px -55% 0px" });
    sections.forEach(function (section) {
      observer.observe(section);
    });
  }

  try {
    injectBrowserLinks();
  } catch (error) {
    /* Leave the templated navigation exactly as it is. */
  }

  try {
    markReadSection();
  } catch (error) {
    /* An unmarked strip is still a working strip. */
  }

  if (!isServedLocally) {
    return;
  }

  rewriteServedLinks();
})();
