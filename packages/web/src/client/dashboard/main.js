import { mountDashboard } from './mount.js';

import './style.css';
import { createViews } from './views.js';

const container = document.getElementById('root');
const secret = location.hash.slice(1);
if (secret) mountDashboard(container, secret, createViews);
else container.textContent = 'Open the private session URL printed by kitia web.';
