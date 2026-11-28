import './styles/tokens.css';
import './styles/app.css';
import './ui/material';

import { registerSW } from 'virtual:pwa-register';
import { ColorblindViewsApp } from './ui/app';

registerSW({
  immediate: true,
});

const mountRoot = document.getElementById('app');
if (mountRoot) {
  const app = new ColorblindViewsApp(mountRoot);
  void app.mount();
}
