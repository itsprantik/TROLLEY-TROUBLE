import '../style.css';
import { Game } from './core/Game';

Game.create(document.getElementById('app')!).then((g) => g.start());
    