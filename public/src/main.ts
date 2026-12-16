import '../../style.css';
import { Game } from './core/Game';

const app = document.getElementById('app');
if (app) Game.create(app).then((g) => g.start());
