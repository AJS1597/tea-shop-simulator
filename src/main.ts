import './styles.css';
import { App } from './ui/App';
import { copy } from './ui/copy';

function boot(): void {
  const overlay = document.getElementById('overlay');
  try {
    new App();
  } catch (err) {
    console.error('Tea Shop Simulator failed to start', err);
    if (overlay) {
      overlay.innerHTML = `<div class="overlay is-open"><div class="panel" role="alert"><p class="panel-copy">${copy.bootFailed}</p></div></div>`;
    }
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
