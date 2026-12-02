(() => {
  if (window.ZUmaPreferences) return;

  const languages = {
    ru: { name: 'Русский', short: 'РУС', language: 'Язык интерфейса', dark: 'Тёмная тема', switchDark: 'Включить тёмную тему', switchLight: 'Включить светлую тему' },
    kk: { name: 'Қазақша', short: 'ҚАЗ', language: 'Интерфейс тілі', dark: 'Қараңғы тақырып', switchDark: 'Қараңғы тақырыпты қосу', switchLight: 'Ашық тақырыпты қосу' },
    en: { name: 'English', short: 'ENG', language: 'Interface language', dark: 'Dark theme', switchDark: 'Switch to dark theme', switchLight: 'Switch to light theme' },
  };
  const root = document.documentElement;
  const systemTheme = window.matchMedia('(prefers-color-scheme: dark)');
  const memory = {};
  const eventName = 'zuma:preferences';
  let preferences;

  function read(key) {
    if (key in memory) return memory[key];
    try { return localStorage.getItem('zuma.' + key); }
    catch { return null; }
  }

  function save(key, value) {
    try {
      localStorage.setItem('zuma.' + key, value);
      delete memory[key];
    } catch {
      memory[key] = value;
    }
    sync();
  }

  function sync() {
    const storedLocale = read('locale');
    const storedTheme = read('theme');
    const locale = Object.hasOwn(languages, storedLocale) ? storedLocale : 'ru';
    const theme = ['light', 'dark'].includes(storedTheme) ? storedTheme : (systemTheme.matches ? 'dark' : 'light');
    if (preferences?.locale === locale && preferences?.theme === theme) return;
    preferences = Object.freeze({ locale, theme });
    root.lang = locale;
    root.dataset.theme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = theme === 'dark' ? '#1d2620' : '#f3f1e7';
    document.dispatchEvent(new CustomEvent(eventName, { detail: preferences }));
  }

  function setLocale(locale) {
    if (Object.hasOwn(languages, locale)) save('locale', locale);
  }

  function setTheme(theme) {
    if (theme === 'light' || theme === 'dark') save('theme', theme);
  }

  window.ZUmaPreferences = Object.freeze({ getSnapshot: () => preferences, setLocale, setTheme });
  window.addEventListener('storage', ({ key }) => {
    if (key === null || key === 'zuma.theme' || key === 'zuma.locale') sync();
  });
  window.addEventListener('pageshow', sync);
  systemTheme.addEventListener('change', sync);
  sync();

  function icon(name, size, className = '') {
    return `<svg class="${className}" width="${size}" height="${size}" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" focusable="false"><use href="/ui/preferences-icons.svg#${name}"></use></svg>`;
  }

  const languageEntries = Object.entries(languages);
  const template = document.createElement('template');
  template.innerHTML = `
    <div class="language-list" role="group">
      ${languageEntries.map(([id, item]) => `<button type="button" data-locale="${id}" lang="${id}" aria-label="${item.name}">${item.short}</button>`).join('')}
    </div>
    <label class="language-menu">
      <span class="language-menu__current" aria-hidden="true"></span>
      ${icon('caret', 12)}
      <select data-language>
        ${languageEntries.map(([id, item]) => `<option value="${id}" lang="${id}">${item.name}</option>`).join('')}
      </select>
    </label>
    <span class="preferences-bar__rule" aria-hidden="true"></span>
    <button class="theme-control" data-theme-button type="button">
      <span class="theme-control__track" aria-hidden="true">
        <span class="theme-control__thumb"></span>
        ${icon('sun', 17, 'theme-control__sun')}${icon('moon', 16, 'theme-control__moon')}
      </span>
    </button>`;

  class ZumaPreferencesElement extends HTMLElement {
    connectedCallback() {
      if (!this.querySelector('.theme-control')) {
        this.append(template.content.cloneNode(true));
        this.addEventListener('click', (event) => {
          const button = event.target.closest('button');
          if (button?.hasAttribute('data-locale')) setLocale(button.dataset.locale);
          else if (button?.hasAttribute('data-theme-button')) setTheme(preferences.theme === 'light' ? 'dark' : 'light');
        });
        this.querySelector('select').addEventListener('change', (event) => setLocale(event.target.value));
      }
      this.render();
      document.addEventListener(eventName, this);
    }

    disconnectedCallback() { document.removeEventListener(eventName, this); }
    handleEvent() { this.render(); }

    render() {
      const { locale, theme } = preferences;
      const copy = languages[locale];
      this.querySelector('.language-list').setAttribute('aria-label', copy.language);
      for (const button of this.querySelectorAll('[data-locale]')) {
        button.setAttribute('aria-pressed', String(button.dataset.locale === locale));
      }
      const picker = this.querySelector('select');
      picker.value = locale;
      picker.setAttribute('aria-label', copy.language);
      this.querySelector('.language-menu__current').textContent = copy.short;
      const toggle = this.querySelector('.theme-control');
      toggle.setAttribute('aria-label', copy.dark);
      toggle.setAttribute('aria-pressed', String(theme === 'dark'));
      toggle.title = theme === 'dark' ? copy.switchLight : copy.switchDark;
    }
  }
  customElements.define('zuma-preferences', ZumaPreferencesElement);
})();
