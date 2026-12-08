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
  });

  // Fehlt ein Bild (z. B. Screenshots noch nicht hochgeladen), bleibt der gezeichnete Platzhalter sichtbar
  document.addEventListener('error', function (event) {
    var el = event.target;
    if (el && el.tagName === 'IMG') el.classList.add('is-missing');
  }, true);
})();
