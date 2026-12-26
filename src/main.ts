import './style.css';
import { runBenchmark } from './app/BenchmarkApp';
import { runGame } from './app/GameApp';

// The game opens in the main menu. The M1 benchmark is a separate entry (?bench, or Settings).
function fail(e: unknown): void {
  console.error(e);
  const p = document.createElement('p');
  p.className = 'load-error';
  p.textContent = `The simulator could not start: ${e instanceof Error ? e.message : String(e)}`;
  document.body.append(p);
}

if (new URLSearchParams(location.search).has('bench')) runBenchmark(document.body).catch(fail);
else runGame(document.body).catch(fail);
