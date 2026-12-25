import './style.css';
import { runBenchmark } from './app/BenchmarkApp';
import { runFlight } from './app/FlightApp';

// The game opens in free flight. The M1 benchmark is a separate entry (?bench, or the menu).
function fail(e: unknown): void {
  console.error(e);
  const p = document.createElement('p');
  p.className = 'load-error';
  p.textContent = `The simulator could not start: ${e instanceof Error ? e.message : String(e)}`;
  document.body.append(p);
}

if (new URLSearchParams(location.search).has('bench')) runBenchmark(document.body).catch(fail);
else runFlight(document.body).catch(fail);
