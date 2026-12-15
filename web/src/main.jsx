import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { paintGround, clearSpriteCache } from './game/render.js';
import { Sound } from './game/sound.js';
import './styles.css';

paintGround();
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { paintGround(); clearSpriteCache(); });
window.addEventListener('pointerdown', () => Sound.init(), { once: true });
createRoot(document.getElementById('root')).render(<App />);
