import './styles/main.css';
import { GameEngine } from './game/GameEngine';
import { UIManager } from './ui/UIManager';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const overlayCanvas = document.getElementById('overlay-canvas') as HTMLCanvasElement;
const uiRoot = document.getElementById('ui-root') as HTMLElement;

if (!canvas || !overlayCanvas || !uiRoot) {
  throw new Error('Missing game mount elements');
}

const engine = new GameEngine(canvas, overlayCanvas);
const ui = new UIManager(uiRoot, engine);

engine.onHudUpdate = (snap) => ui.render(snap);
engine.emitHud();
engine.startLoop();

(window as unknown as { __aetherEngine?: GameEngine }).__aetherEngine = engine;
