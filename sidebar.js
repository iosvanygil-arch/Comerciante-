const toggle = document.getElementById('sidebarToggle');
const navigation = document.getElementById('sideNavigation');
if (toggle && navigation) {
  const backdrop = document.createElement('div');
  backdrop.id = 'sidebarBackdrop';
  backdrop.setAttribute('aria-hidden', 'true');
  document.body.append(backdrop);

  const setOpen = (open) => {
    document.body.classList.toggle('sidebar-open', open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? 'Cerrar menú lateral' : 'Abrir menú lateral');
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
  window.addEventListener('resize', () => {
    if (window.matchMedia('(min-width: 1121px)').matches) setOpen(false);
  });
}
