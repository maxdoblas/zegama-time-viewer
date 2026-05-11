import { useState, useMemo, useEffect } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  Line, Legend, Area, ComposedChart
} from 'recharts';
import { Activity, Clock, Trophy, Calculator, Search, UserX, Calendar } from 'lucide-react';
import raceDataAll from './assets/race_data_all.json';
import './App.css';

interface Runner {
  rank: string;
  bib: string;
  name: string;
  finish_time: string | null;
  finish_seconds: number | null;
  checkpoints: (string | null)[];
}

interface YearData {
  checkpoints: string[];
  results: Runner[];
}

const allData = raceDataAll as Record<string, YearData>;
const availableYears = Object.keys(allData).sort((a, b) => b.localeCompare(a));

function timeToSeconds(t: string | null): number | null {
  if (!t) return null;
  const parts = t.split(':').map(Number);
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return null;
}

function secondsToTime(s: number | null): string {
  if (s === null || isNaN(s)) return "DNF";
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.round(s % 60);
  return `${h}:${m.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`;
}

const RUNNER_COLORS = ['#aa3bff', '#ef4444', '#10b981', '#3b82f6', '#f59e0b', '#ec4899', '#8b5cf6'];

function App() {
  const [selectedYear, setSelectedYear] = useState(availableYears[0]);
  const [searchTerm, setSearchSearchTerm] = useState('');
  const [selectedRunnerBibs, setSelectedRunnerBibs] = useState<string[]>([]);
  
  const currentYearData = useMemo(() => allData[selectedYear], [selectedYear]);
  const checkpoints = useMemo(() => [...currentYearData.checkpoints, "FINISH"], [currentYearData]);
  const raceData = currentYearData.results;

  const [predictorTimes, setPredictorTimes] = useState<string[]>(new Array(currentYearData.checkpoints.length).fill(''));

  // Reset state when year changes
  useEffect(() => {
    setSelectedRunnerBibs([]);
    setPredictorTimes(new Array(currentYearData.checkpoints.length).fill(''));
  }, [selectedYear]);

  const toggleRunner = (bib: string) => {
    setSelectedRunnerBibs(prev => 
      prev.includes(bib) ? prev.filter(b => b !== bib) : [...prev, bib]
    );
  };

  const finishers = useMemo(() => raceData.filter(r => r.finish_seconds !== null), [raceData]);

  const selectedRunners = useMemo(() => 
    raceData.filter(r => selectedRunnerBibs.includes(r.bib)), 
  [selectedRunnerBibs, raceData]);

  const statsByCheckpoint = useMemo(() => {
    return checkpoints.map((_, i) => {
      const isFinish = i === checkpoints.length - 1;
      const times = finishers
        .map(r => isFinish ? r.finish_seconds : timeToSeconds(r.checkpoints[i]))
        .filter((t): t is number => t !== null);
      
      if (times.length === 0) return { mean: 0, stdDev: 0 };
      const mean = times.reduce((a, b) => a + b, 0) / times.length;
      const stdDev = Math.sqrt(times.map(x => Math.pow(x - mean, 2)).reduce((a, b) => a + b, 0) / times.length);
      
      return { mean, stdDev };
    });
  }, [finishers, checkpoints]);

  const top10AvgPacing = useMemo(() => {
    const avg = new Array(checkpoints.length).fill(0);
    const top10 = raceData.slice(0, 10);
    top10.forEach(r => {
      r.checkpoints.forEach((cp, i) => {
        if (i < checkpoints.length - 1) {
          avg[i] += (timeToSeconds(cp) || 0) / 10;
        }
      });
      avg[checkpoints.length - 1] += (r.finish_seconds || 0) / 10;
    });
    return avg;
  }, [raceData, checkpoints]);

  const medianPacing = useMemo(() => {
    if (finishers.length === 0) return new Array(checkpoints.length).fill(0);
    const midIdx = Math.floor(finishers.length / 2);
    const sorted = [...finishers].sort((a, b) => a.finish_seconds! - b.finish_seconds!);
    const median = sorted[midIdx];
    const pacing = median.checkpoints.map(cp => timeToSeconds(cp));
    pacing.push(median.finish_seconds);
    return pacing;
  }, [finishers, checkpoints]);

  const prediction = useMemo(() => {
    const entered = predictorTimes.map(t => {
      if (!t || !t.includes(':')) return null;
      return timeToSeconds(t);
    });
    
    const lastIdx = entered.map((v, i) => v !== null ? i : -1).reduce((max, curr) => Math.max(max, curr), -1);
    if (lastIdx === -1) return null;

    const lastTime = entered[lastIdx]!;
    const medianLastTime = medianPacing[lastIdx]!;
    if (!medianLastTime) return null;
    const ratio = lastTime / medianLastTime;

    const estimatedPacing = checkpoints.map((_, i) => {
      if (entered[i] !== null) return entered[i];
      if (medianPacing[i] === null) return null;
      return Math.round(medianPacing[i]! * ratio);
    });

    return {
      estimatedFinish: secondsToTime(Math.round(medianPacing[checkpoints.length - 1]! * ratio)),
      ratio: ratio.toFixed(2),
      pacing: estimatedPacing
    };
  }, [predictorTimes, medianPacing, checkpoints]);

  const pacingData = useMemo(() => {
    return checkpoints.map((name, i) => {
      const stats = statsByCheckpoint[i];
      const isFinish = i === checkpoints.length - 1;
      
      const dataPoint: any = {
        name,
        top10: top10AvgPacing[i],
        median: medianPacing[i],
        mean: stats.mean,
        sdRange: [Math.max(0, stats.mean - stats.stdDev), stats.mean + stats.stdDev],
      };

      selectedRunners.forEach((runner, idx) => {
        dataPoint[`runner_${idx}`] = isFinish ? runner.finish_seconds : timeToSeconds(runner.checkpoints[i]);
      });

      if (prediction) {
        dataPoint.predicted = prediction.pacing[i];
      }

      return dataPoint;
    });
  }, [top10AvgPacing, medianPacing, selectedRunners, statsByCheckpoint, checkpoints, prediction]);

  const histogramData = useMemo(() => {
    const binSize = 15 * 60; // 15 minutes
    const bins: { [key: number]: number } = {};
    finishers.forEach(r => {
      const bin = Math.floor(r.finish_seconds! / binSize) * binSize;
      bins[bin] = (bins[bin] || 0) + 1;
    });
    return Object.keys(bins).map(bin => ({
      time: secondsToTime(Number(bin)).split(':').slice(0, 2).join(':'),
      count: bins[Number(bin)],
      seconds: Number(bin)
    })).sort((a, b) => a.seconds - b.seconds);
  }, [finishers]);

  const dnfDistribution = useMemo(() => {
    const dnfs = raceData.filter(r => r.rank === "DNF");
    const counts = new Array(checkpoints.length).fill(0);
    
    dnfs.forEach(r => {
      const firstNullIdx = r.checkpoints.findIndex(cp => cp === null);
      if (firstNullIdx !== -1) {
        counts[firstNullIdx]++;
      } else if (r.finish_time === null) {
        counts[checkpoints.length - 1]++;
      }
    });

    return checkpoints.map((name, i) => ({
      name,
      count: counts[i]
    }));
  }, [raceData, checkpoints]);

  const filteredRunners = useMemo(() => {
    return raceData.filter(r => 
      r.name.toLowerCase().includes(searchTerm.toLowerCase()) || 
      r.bib.includes(searchTerm)
    ).slice(0, 50);
  }, [searchTerm, raceData]);

  return (
    <div className="container">
      <header className="header">
        <div className="title-group">
          <h1>Zegama Aizkorri Analysis</h1>
          <div className="year-selector">
            <Calendar size={18} />
            <select value={selectedYear} onChange={(e) => setSelectedYear(e.target.value)}>
              {availableYears.map(y => <option key={y} value={y}>{y}</option>)}
            </select>
          </div>
        </div>
        <div className="search-bar">
          <Search size={20} />
          <input 
            type="text" 
            placeholder="Search by name or bib..." 
            value={searchTerm}
            onChange={(e) => setSearchSearchTerm(e.target.value)}
          />
        </div>
      </header>

      <main className="grid">
        <section className="card histogram">
          <h2><Activity size={20} /> Finish Time Distribution ({selectedYear})</h2>
          <div className="chart-container">
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={histogramData}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#eee" />
                <XAxis dataKey="time" />
                <YAxis />
                <Tooltip 
                  contentStyle={{ backgroundColor: '#fff', borderRadius: '8px', border: '1px solid #ddd' }}
                  formatter={(value: any) => [value, 'Runners']}
                />
                <Bar dataKey="count" fill="#aa3bff" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="card predictor">
          <h2><Calculator size={20} /> Pacing Predictor / Manual</h2>
          <p className="hint">Enter one split for prediction, or all splits for a manual line.</p>
          <div className="predictor-inputs-scroll">
            <div className="predictor-inputs">
              {currentYearData.checkpoints.map((cp, i) => (
                <div key={cp} className="input-group">
                  <label>{cp}</label>
                  <input 
                    type="text" 
                    placeholder="H:MM:SS" 
                    value={predictorTimes[i]}
                    onChange={(e) => {
                      const next = [...predictorTimes];
                      next[i] = e.target.value;
                      setPredictorTimes(next);
                    }}
                  />
                </div>
              ))}
            </div>
          </div>
          {prediction && (
            <div className="prediction-result">
              <div className="pred-label">Estimated Finish</div>
              <div className="pred-value">{prediction.estimatedFinish}</div>
              <div className="pred-hint">Pacing ratio: {prediction.ratio}x median</div>
            </div>
          )}
        </section>

        <section className="card pacing">
          <h2><Clock size={20} /> Pacing Comparison</h2>
          <div className="chart-container">
            <ResponsiveContainer width="100%" height={400}>
              <ComposedChart data={pacingData}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#eee" />
                <XAxis dataKey="name" />
                <YAxis domain={['auto', 'auto']} tickFormatter={(s) => secondsToTime(s).split(':').slice(0,2).join(':')} />
                <Tooltip labelStyle={{color: '#333'}} formatter={(value: any) => {
                  if (Array.isArray(value)) return [value.map(v => secondsToTime(v)).join(' - '), 'SD Range'];
                  return [secondsToTime(value), 'Time'];
                }} />
                <Legend />
                <Area dataKey="sdRange" fill="#f1f5f9" stroke="none" name="Std Dev Range" />
                <Line type="monotone" dataKey="top10" stroke="#f59e0b" name="Top 10 Avg" strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="median" stroke="#64748b" name="Median" strokeWidth={2} dot={false} />
                
                {selectedRunners.map((runner, idx) => (
                  <Line 
                    key={runner.bib}
                    type="monotone" 
                    dataKey={`runner_${idx}`} 
                    stroke={RUNNER_COLORS[idx % RUNNER_COLORS.length]} 
                    name={runner.name} 
                    strokeWidth={3} 
                    dot={{ r: 4 }} 
                  />
                ))}

                {prediction && (
                  <Line 
                    type="monotone" 
                    dataKey="predicted" 
                    stroke="#3b82f6" 
                    name="Prediction/Manual" 
                    strokeWidth={4} 
                    strokeDasharray="5 5"
                    dot={{ r: 6 }} 
                  />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="card dnf">
          <h2><UserX size={20} /> DNF Distribution</h2>
          <p className="hint">Runners who dropped out at each checkpoint ({selectedYear}).</p>
          <div className="chart-container">
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={dnfDistribution}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#eee" />
                <XAxis dataKey="name" />
                <YAxis />
                <Tooltip 
                  contentStyle={{ backgroundColor: '#fff', borderRadius: '8px', border: '1px solid #ddd' }}
                  formatter={(value: any) => [value, 'DNF']}
                />
                <Bar dataKey="count" fill="#ef4444" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="card leaderboard">
          <h2><Trophy size={20} /> Leaderboard ({selectedYear})</h2>
          <div className="table-scroll">
            <table className="runners-table">
              <thead>
                <tr>
                  <th>Rank</th>
                  <th>Bib</th>
                  <th>Name</th>
                  <th>Finish</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredRunners.map(runner => {
                  const isSelected = selectedRunnerBibs.includes(runner.bib);
                  return (
                    <tr key={runner.bib} className={isSelected ? 'selected' : ''}>
                      <td>{runner.rank}</td>
                      <td>{runner.bib}</td>
                      <td className="runner-name">{runner.name}</td>
                      <td>{runner.finish_time || 'DNF'}</td>
                      <td>
                        <button 
                          className={`btn-analyze ${isSelected ? 'active' : ''}`}
                          onClick={() => toggleRunner(runner.bib)}
                        >
                          {isSelected ? 'Remove' : 'Compare'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </main>
      <footer className="footer">
        <p>Zegama Aizkorri Results Analysis Tool - {availableYears.join(' / ')}</p>
      </footer>
    </div>
  );
}

export default App;
