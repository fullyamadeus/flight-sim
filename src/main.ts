import './style.css';
import { runBenchmark } from './app/BenchmarkApp';
import { runFlight } from './app/FlightApp';

// The game opens in free flight. The M1 benchmark is a separate entry (?bench, or the menu).
if (new URLSearchParams(location.search).has('bench')) runBenchmark(document.body);
else runFlight(document.body);
