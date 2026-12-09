// Sprachumschalter EN/DE für die Startseite. Läuft im <head>, damit beim Laden nichts springt.
// Ohne JavaScript bleibt die Seite englisch (styles.css blendet dann die deutschen Texte aus).
(function () {
  var KEY = 'incuzio-lang';
  var TITLES = {
    en: 'Incuzio – a living memory for your project',
    de: 'Incuzio – das lebende Gedächtnis deines Projekts',
  };
  // Attribute mit deutscher Fassung in data-de-…; href/hreflang z. B. für den Link zur Datenschutzerklärung
  var ATTRS = ['aria-label', 'alt', 'href', 'hreflang'];
  var root = document.documentElement;
  root.classList.add('js');

  function stored() {
    try { return localStorage.getItem(KEY); } catch (e) { return null; }
  }

  function swapAttributes(lang) {
    ATTRS.forEach(function (attr) {
      var nodes = document.querySelectorAll('[data-de-' + attr + ']');
      for (var i = 0; i < nodes.length; i++) {
        var el = nodes[i];
        var en = el.getAttribute('data-en-' + attr);
        if (en === null) {
          en = el.getAttribute(attr) || '';
          el.setAttribute('data-en-' + attr, en);
        }
        el.setAttribute(attr, lang === 'de' ? el.getAttribute('data-de-' + attr) : en);
      }
    });
  }

  function apply(lang) {
    lang = lang === 'de' ? 'de' : 'en';
    root.setAttribute('data-lang', lang);
    root.setAttribute('lang', lang);
    document.title = TITLES[lang];
    if (document.readyState === 'loading') return;
    swapAttributes(lang);
    var buttons = document.querySelectorAll('[data-set-lang]');
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].setAttribute('aria-pressed', String(buttons[i].getAttribute('data-set-lang') === lang));
    }
  }

  apply(stored());

  document.addEventListener('DOMContentLoaded', function () {
    apply(root.getAttribute('data-lang'));
    document.addEventListener('click', function (event) {
      var button = event.target.closest && event.target.closest('[data-set-lang]');
      if (!button) return;
      var lang = button.getAttribute('data-set-lang');
      try { localStorage.setItem(KEY, lang); } catch (e) { /* privater Modus: dann eben nur für diesen Besuch */ }
      apply(lang);
    });
    initTour();
    initViews();
  });

  var reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Tour-Video: großer Startknopf, Kapitel springen an die Stelle, Schnellstart-Knöpfe scrollen hoch und spielen ab.
  // Das Video lädt erst beim ersten Klick (preload="none"), damit die Seite schnell bleibt.
  function initTour() {
    var fig = document.getElementById('tour');
    var video = fig && fig.querySelector('video');
    if (!video) return;
    var chapters = Array.prototype.slice.call(fig.querySelectorAll('[data-t]'));
    var times = chapters.map(function (c) { return Number(c.getAttribute('data-t')) || 0; });
    // Bis zum Start nur der große Knopf; die Steuerleiste kommt mit dem ersten Abspielen (ohne JavaScript ist sie immer da)
    video.controls = false;
    // Wer im Browser „Datensparen“ eingeschaltet hat, bekommt auch auf großen Bildschirmen die kleinere Fassung
    if (navigator.connection && navigator.connection.saveData) {
      var hd = video.querySelector('source[media]');
      if (hd) hd.remove();
    }

    function play(t, scroll) {
      fig.classList.add('is-started');
      video.controls = true;
      if (scroll) fig.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'center' });
      var go = function () {
        if (typeof t === 'number') { try { video.currentTime = t; } catch (e) { /* noch nicht spulbar */ } }
        var started = video.play();
        if (started && started.catch) started.catch(function () { /* z. B. vom Browser blockiert: Steuerung bleibt sichtbar */ });
      };
      if (video.readyState >= 1) go();
      else {
        video.addEventListener('loadedmetadata', go, { once: true });
        video.preload = 'auto';
        video.load();
      }
    }

    function markChapter() {
      var now = video.currentTime + 0.3, current = -1;
      for (var i = 0; i < times.length; i++) if (times[i] <= now) current = i;
      chapters.forEach(function (c, i) {
        if (i === current) c.setAttribute('aria-current', 'true'); else c.removeAttribute('aria-current');
      });
    }

    fig.querySelector('[data-tour-play]').addEventListener('click', function () { play(null, false); });
    video.addEventListener('play', function () { fig.classList.add('is-started'); video.controls = true; });
    video.addEventListener('timeupdate', markChapter);
    video.addEventListener('seeked', markChapter);
    document.addEventListener('click', function (event) {
      var el = event.target.closest && event.target.closest('[data-t], [data-tour-jump]');
      if (!el) return;
      var jump = el.hasAttribute('data-tour-jump');
      play(Number(el.getAttribute(jump ? 'data-tour-jump' : 'data-t')) || 0, jump);
    });
  }

  // Ansichten: Reiter nach dem WAI-ARIA-Muster (Pfeiltasten, Pos1/Ende), dazu Zurück/Weiter.
  // Ohne JavaScript stehen alle Bilder untereinander.
  function initViews() {
    var box = document.querySelector('[data-views]');
    if (!box) return;
    var list = box.querySelector('[role="tablist"]');
    var tabs = Array.prototype.slice.call(box.querySelectorAll('[role="tab"]'));
    var count = box.querySelector('[data-view-count]');
    var current = 0;

    function show(index, focus) {
      current = (index + tabs.length) % tabs.length;
      tabs.forEach(function (tab, i) {
        var on = i === current;
        tab.setAttribute('aria-selected', String(on));
        tab.tabIndex = on ? 0 : -1;
        var panel = document.getElementById(tab.getAttribute('aria-controls'));
        if (panel) panel.hidden = !on;
      });
      if (count) count.textContent = (current + 1) + ' / ' + tabs.length;
      var tab = tabs[current];
      // Nur die Reiterleiste seitlich mitführen, die Seite selbst nicht verschieben
      var left = tab.offsetLeft - list.offsetLeft, right = left + tab.offsetWidth;
      if (left < list.scrollLeft || right > list.scrollLeft + list.clientWidth) {
        list.scrollTo({ left: Math.max(0, left - 24), behavior: reducedMotion ? 'auto' : 'smooth' });
      }
      if (focus) tab.focus();
    }

    tabs.forEach(function (tab, i) {
      tab.addEventListener('click', function () { show(i, false); });
      tab.addEventListener('keydown', function (event) {
        var next = { ArrowRight: current + 1, ArrowLeft: current - 1, Home: 0, End: tabs.length - 1 }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        show(next, true);
      });
    });
    Array.prototype.forEach.call(box.querySelectorAll('[data-view-step]'), function (button) {
      button.addEventListener('click', function () { show(current + Number(button.getAttribute('data-view-step')), false); });
    });
    show(0, false);
    box.classList.add('is-ready');
  }

  // Fehlt ein Bild (z. B. Screenshots noch nicht hochgeladen), bleibt der gezeichnete Platzhalter sichtbar
  document.addEventListener('error', function (event) {
    var el = event.target;
    if (el && el.tagName === 'IMG') el.classList.add('is-missing');
  }, true);
})();
