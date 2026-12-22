const toggle = document.getElementById('sidebarToggle');
const navigation = document.getElementById('sideNavigation');

if (toggle && navigation) {
  const backdrop = document.createElement('div');
  backdrop.id = 'sidebarBackdrop';
  backdrop.setAttribute('aria-hidden', 'true');
  document.body.append(backdrop);

  const desktop = window.matchMedia('(min-width: 900px)');
  const setOpen = (open) => {
    const visible = Boolean(open) && !desktop.matches;
    document.body.classList.toggle('sidebar-open', visible);
    toggle.setAttribute('aria-expanded', String(visible));
    toggle.setAttribute('aria-label', visible ? 'Cerrar menú lateral' : 'Abrir menú lateral');
    backdrop.setAttribute('aria-hidden', String(!visible));
    if (visible) {
      const firstItem = navigation.querySelector('button.nav:not([hidden])');
      firstItem?.focus({ preventScroll: true });
    } else if (document.activeElement && navigation.contains(document.activeElement)) {
      toggle.focus({ preventScroll: true });
    }
  };

  toggle.addEventListener('click', () => {
    setOpen(!document.body.classList.contains('sidebar-open'));
  });
  backdrop.addEventListener('click', () => setOpen(false));
  navigation.addEventListener('click', (event) => {
    if (event.target.closest('button.nav')) setOpen(false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') setOpen(false);
  });
  desktop.addEventListener('change', () => setOpen(false));
}
