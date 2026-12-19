import '../../style.css';
import { Game } from './core/Game';
import { crazyGames } from './platform/CrazyGames';
const app = document.getElementById('app');
if (app) {
  crazyGames.init().then(() => {
    crazyGames.loading(true);
    return Game.create(app).then((g) => {
      g.start();
      crazyGames.loading(false);
    });
  });
}
