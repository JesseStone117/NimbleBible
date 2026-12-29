import '../css/collections.css';
import '../css/search.css';
import '../css/tabs.css';
import './data.js';
import './reading-player.js';
import './audio.js';
import './app-navigation.js';
import './app-nimble.js';
import './app-verse-selection.js';
import './app-tabs.js';
import './app-search.js';
import './app-collections.js';
import './app-home.js';
import './app-backup.js';
import './app.js';

const manifestLink = document.createElement('link');
manifestLink.rel = 'manifest';
manifestLink.href = '/manifest.json';
document.head.appendChild(manifestLink);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js').catch(error => {
            console.warn('Offline reading is unavailable.', error);
        });
    });
}
