import { useState } from 'react';
import { BrainCircuit, Sparkles, TrendingUp, Download, Eye, FileText, CheckCircle2, MessageSquare, Flame } from 'lucide-react';
import { AIInsight } from '../types';

interface IntelligenceScreenProps {
  insights: AIInsight[];
  onTriggerAction: (title: string) => void;
}

export default function IntelligenceScreen({ insights, onTriggerAction }: IntelligenceScreenProps) {
  const [selectedFactor, setSelectedFactor] = useState<'Standard' | 'Rainy Weekend' | 'Concert Event' | 'Heatwave'>('Standard');
  const [isGeneratingDraft, setIsGeneratingDraft] = useState(false);
  const [draftReply, setDraftReply] = useState('');

  // Forecast multipliers
  const factors = {
    'Standard': { multiplier: 1.0, description: 'Average reservation occupancy and baseline prep speeds.' },
    'Rainy Weekend': { multiplier: 1.18, description: 'Delivery surge (+35%), slower table turn, high appetite for hot curries.' },
    'Concert Event': { multiplier: 1.35, description: 'High floor velocity, pre-theatre rush (5-7 PM), quick beverage turns.' },
    'Heatwave': { multiplier: 0.92, description: 'Lighter patio occupancy, high volume of mocktails/drinks, lower main course orders.' }
  };

  const actualRevenue = [112000, 115000, 128000, 134000, 142000, 145000, 139000];
  const predictedRevenueBase = [115000, 118000, 125000, 138000, 148000, 150000, 142000];

  const currentMultiplier = factors[selectedFactor].multiplier;
  const predictedRevenue = predictedRevenueBase.map(v => Math.round(v * currentMultiplier));

  // Sentiment response generator
  const handleGenerateReply = () => {
    setIsGeneratingDraft(true);
    setDraftReply('');
    setTimeout(() => {
      setDraftReply(
        `Dear Guest, Thank you for sharing your feedback regarding the wait time on Tuesday night. We are thrilled you enjoyed the exceptional quality of our culinary offerings! To address the transition speeds, our AI Floor Allocator is deploying extra kitchen-runners starting next Tuesday to ensure a flawless experience. We would love to host you again soon with a complimentary starter. - Julian V., General Manager`
      );
      setIsGeneratingDraft(false);
    }, 1200);
  };

  return (
    <div id="intelligence_screen" className="space-y-8 animate-fade-in p-8 selection:bg-[#E2B659] selection:text-black">
      {/* Header Banner */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1.5 bg-[#E2B659]/10 border border-[#E2B659]/20 text-[#E2B659] rounded-lg">
              <BrainCircuit size={18} />
            </span>
            <span className="font-mono text-xs font-bold text-[#E2B659] uppercase tracking-wider">Intelligence Suite</span>
          </div>
          <h2 className="font-sans text-2xl font-bold text-white tracking-tight mt-1.5">
            Predictive AI Insights
          </h2>
          <p className="text-sm text-gray-400 mt-1 max-w-2xl">
            Harnessing neural data patterns to optimize table turns, food waste, and revenue forecasts.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button 
            onClick={() => onTriggerAction('Export Intelligence Report')}
            className="px-3.5 py-2 bg-[#131B2E] border border-[#202E45]/80 hover:border-[#E2B659]/40 text-xs text-white font-mono rounded-lg flex items-center gap-2 cursor-pointer transition-colors"
          >
            <Download size={14} />
            <span>EXPORT REPORT</span>
          </button>
          <button 
            onClick={() => onTriggerAction('New Strategy Integration')}
            className="px-3.5 py-2 bg-[#E2B659] hover:bg-[#c99a3c] text-black text-xs font-mono font-bold rounded-lg flex items-center gap-2 cursor-pointer transition-all shadow-md shadow-[#E2B659]/10"
          >
            <Sparkles size={14} />
            <span>NEW STRATEGY</span>
          </button>
        </div>
      </div>

      {/* Forecasting Control Panel */}
      <div className="bg-[#1C160F] border border-[#3E2F1F] p-5 rounded-xl">
        <h3 className="text-xs font-mono font-bold text-[#E2B659] uppercase tracking-wider mb-3 flex items-center gap-1.5">
          <Flame size={14} /> Forecast Scenario Simulator
        </h3>
        <div className="flex flex-wrap gap-2.5">
          {(Object.keys(factors) as Array<keyof typeof factors>).map((fact) => (
            <button
              key={fact}
              onClick={() => setSelectedFactor(fact)}
              className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold border transition-colors cursor-pointer ${
                selectedFactor === fact
                  ? 'bg-[#E2B659] text-black border-[#E2B659]'
                  : 'bg-[#151E2E]/60 text-gray-400 border-[#202E45] hover:text-white hover:bg-[#151E2E]'
              }`}
            >
              {fact} (x{factors[fact].multiplier})
            </button>
          ))}
        </div>
        <p className="text-xs text-gray-400 mt-3 font-sans">
          <strong className="text-white">Active Factor Impact:</strong> {factors[selectedFactor].description}
        </p>
      </div>

      {/* Main Insights Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Revenue Forecast Chart (Col-span 7) */}
        <div className="bg-[#131B2E]/90 border border-[#202E45]/80 p-6 rounded-xl shadow-md lg:col-span-7 flex flex-col justify-between min-h-[400px]">
          <div>
            <div className="flex justify-between items-center mb-6">
              <div>
                <h4 className="font-sans font-bold text-white text-sm tracking-tight">Revenue Forecast Model</h4>
                <p className="text-xs text-gray-400 mt-1">Predicted vs Actual performance over the last 7 peak nights</p>
              </div>
              <div className="flex items-center gap-4 text-[10px] font-mono">
                <div className="flex items-center gap-1.5 text-gray-400">
                  <span className="w-3 h-3 bg-[#E2B659]/30 rounded"></span> Actual
                </div>
                <div className="flex items-center gap-1.5 text-[#E2B659]">
                  <span className="w-3 h-3 bg-[#E2B659] rounded"></span> AI Predicted
                </div>
              </div>
            </div>

            {/* Custom Responsive Chart using SVGs */}
            <div className="relative h-60 mt-4 border-b border-[#202E45]/60 pb-3">
              {/* Grid lines */}
              <div className="absolute inset-x-0 top-0 border-t border-[#202E45]/20 h-px"></div>
              <div className="absolute inset-x-0 top-1/3 border-t border-[#202E45]/20 h-px"></div>
              <div className="absolute inset-x-0 top-2/3 border-t border-[#202E45]/20 h-px"></div>

              <div className="absolute inset-0 flex items-end justify-between px-4">
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day, idx) => {
                  const maxVal = 210000;
                  const actualHeight = (actualRevenue[idx] / maxVal) * 100;
                  const predHeight = (predictedRevenue[idx] / maxVal) * 100;

                  return (
                    <div key={idx} className="flex flex-col items-center flex-1 h-full justify-end group px-2">
                      <div className="w-full flex items-end justify-center gap-1.5 h-full relative">
                        {/* Tooltip */}
                        <div className="opacity-0 group-hover:opacity-100 absolute -translate-y-48 bg-gray-950 text-white text-[9px] font-mono py-1 px-2 rounded pointer-events-none transition-opacity duration-200 border border-[#202E45] shadow-xl z-10 w-24 text-center">
                          <p className="text-[#E2B659] font-bold">Act: ₹{(actualRevenue[idx]/1000).toFixed(0)}K</p>
                          <p className="text-white">Pred: ₹{(predictedRevenue[idx]/1000).toFixed(0)}K</p>
                        </div>

                        {/* Actual Bar */}
                        <div 
                          className="w-4 bg-[#1C2C45] hover:bg-[#25395A] rounded-t transition-all duration-700"
                          style={{ height: `${actualHeight}%` }}
                        ></div>

                        {/* Predicted Bar */}
                        <div 
                          className="w-4 bg-[#E2B659] hover:bg-[#F3C76D] rounded-t transition-all duration-700"
                          style={{ height: `${predHeight}%` }}
                        ></div>
                      </div>
                      <span className="text-[10px] font-mono text-gray-400 mt-2">{day}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between text-xs text-gray-400 font-sans pt-4 mt-2">
            <span className="flex items-center gap-1.5 font-mono text-emerald-400">
              <TrendingUp size={14} /> Model Accuracy: 96.2%
            </span>
            <span className="font-mono text-gray-500">Last updated: 3 mins ago</span>
          </div>
        </div>

        {/* Staffing Efficiency (Col-span 5) */}
        <div className="bg-[#131B2E]/90 border border-[#202E45]/80 p-6 rounded-xl shadow-md lg:col-span-5 flex flex-col justify-between min-h-[400px]">
          <div>
            <div className="flex justify-between items-start mb-6">
              <div>
                <h4 className="font-sans font-bold text-white text-sm tracking-tight">Staffing Efficiency</h4>
                <p className="text-xs text-gray-400 mt-1">AI floor coverage optimization stats</p>
              </div>
              <span className="text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 text-[10px] font-mono font-bold px-2 py-0.5 rounded">
                88% Efficiency (+4%)
              </span>
            </div>

            <div className="space-y-5">
              <div className="p-4.5 bg-[#1C160F] border border-[#3E2F1F] rounded-xl">
                <h5 className="text-xs font-mono font-bold text-[#E2B659] uppercase mb-1">Recommended Deployment</h5>
                <p className="text-xs text-gray-300 leading-relaxed mt-1">
                  Expected dinner rush at <span className="text-white font-semibold">7:30 PM Friday</span>. Suggest adding one runner for the patio section and prep-phasing the grill station early to handle the high density of reservations.
                </p>
                <div className="mt-4 flex gap-2">
                  <button 
                    onClick={() => onTriggerAction('Deploy Extra Patio Runner')}
                    className="px-3 py-1.5 bg-[#E2B659] hover:bg-[#c99a3c] text-black font-semibold text-[10px] font-mono rounded cursor-pointer transition-colors"
                  >
                    DEPLOY RUNNER
                  </button>
                  <button 
                    onClick={() => onTriggerAction('Dismiss Staffing Suggestion')}
                    className="px-3 py-1.5 bg-[#131B2E] border border-[#202E45] hover:border-red-500/30 text-gray-400 hover:text-white text-[10px] font-mono rounded cursor-pointer transition-colors"
                  >
                    DISMISS
                  </button>
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex justify-between text-xs font-mono">
                  <span className="text-gray-400">Section A Wait Times:</span>
                  <span className="text-emerald-400 font-bold">12m (Optimal)</span>
                </div>
                <div className="w-full bg-[#1A253D] h-1.5 rounded-full overflow-hidden">
                  <div className="bg-emerald-500 h-full w-[85%]"></div>
                </div>

                <div className="flex justify-between text-xs font-mono pt-1">
                  <span className="text-gray-400">Patio/Deck Latency:</span>
                  <span className="text-amber-500 font-bold">18m (Average)</span>
                </div>
                <div className="w-full bg-[#1A253D] h-1.5 rounded-full overflow-hidden">
                  <div className="bg-amber-500 h-full w-[60%]"></div>
                </div>
              </div>
            </div>
          </div>

          <div className="text-[10px] font-mono text-gray-500 mt-4 border-t border-[#202E45]/30 pt-4 uppercase">
            * Shift allocator runs hourly sync on table turnovers.
          </div>
        </div>
      </div>

      {/* Bottom Row: Growth Opportunities & Sentiment Analysis */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Top Growth Opportunities (Col-span 6) */}
        <div className="bg-[#131B2E]/90 border border-[#202E45]/80 p-6 rounded-xl shadow-md lg:col-span-6 flex flex-col justify-between">
          <div>
            <h4 className="font-sans font-bold text-white text-sm tracking-tight mb-4">Top Growth Opportunities</h4>
            
            <div className="space-y-3">
              <div className="p-3 bg-[#131B2E] border border-[#202E45]/60 rounded-lg flex items-center justify-between group hover:border-[#E2B659]/30 transition-all cursor-pointer" onClick={() => onTriggerAction('Waste minimization plan')}>
                <div className="flex items-center gap-3">
                  <span className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-400 flex items-center justify-center font-mono font-bold text-xs">
                    01
                  </span>
                  <div>
                    <h5 className="text-xs font-sans font-semibold text-gray-200 group-hover:text-white transition-colors">Reduce waste on Fresh Cream</h5>
                    <p className="text-[10px] font-mono text-gray-400 mt-0.5">Predicted savings: ₹24,000 / month</p>
                  </div>
                </div>
                <span className="text-xs font-mono text-emerald-400 font-bold">+18% Efficiency</span>
              </div>

              <div className="p-3 bg-[#131B2E] border border-[#202E45]/60 rounded-lg flex items-center justify-between group hover:border-[#E2B659]/30 transition-all cursor-pointer" onClick={() => onTriggerAction('Pricing optimization plan')}>
                <div className="flex items-center gap-3">
                  <span className="w-8 h-8 rounded-lg bg-amber-500/10 text-amber-500 flex items-center justify-center font-mono font-bold text-xs">
                    02
                  </span>
                  <div>
                    <h5 className="text-xs font-sans font-semibold text-gray-200 group-hover:text-white transition-colors">Optimize Pricing on High-Volume Coffee</h5>
                    <p className="text-[10px] font-mono text-gray-400 mt-0.5">Projected revenue uplift: +3.2%</p>
                  </div>
                </div>
                <span className="text-xs font-mono text-amber-500 font-bold">+₹12,500 / mo</span>
              </div>

              <div className="p-3 bg-[#131B2E] border border-[#202E45]/60 rounded-lg flex items-center justify-between group hover:border-[#E2B659]/30 transition-all cursor-pointer" onClick={() => onTriggerAction('Grill station prep strategy')}>
                <div className="flex items-center gap-3">
                  <span className="w-8 h-8 rounded-lg bg-[#E2B659]/10 text-[#E2B659] flex items-center justify-center font-mono font-bold text-xs">
                    03
                  </span>
                  <div>
                    <h5 className="text-xs font-sans font-semibold text-gray-200 group-hover:text-white transition-colors">Optimize Prep-Times for Grill Station</h5>
                    <p className="text-[10px] font-mono text-gray-400 mt-0.5">Reduces overall table turnover speed</p>
                  </div>
                </div>
                <span className="text-xs font-mono text-[#E2B659] font-bold">-8m Turnover</span>
              </div>
            </div>
          </div>

          <div className="text-[10px] font-mono text-gray-500 mt-5 pt-3 border-t border-[#202E45]/30 uppercase">
            * Opportunities are derived from menu logs and stock supply data.
          </div>
        </div>

        {/* Sentiment Analysis (Col-span 6) */}
        <div className="bg-[#131B2E]/90 border border-[#202E45]/80 p-6 rounded-xl shadow-md lg:col-span-6 flex flex-col justify-between">
          <div>
            <div className="flex justify-between items-center mb-4">
              <h4 className="font-sans font-bold text-white text-sm tracking-tight">AI Sentiment Analysis</h4>
              <span className="flex items-center gap-1 text-[10px] font-mono font-bold text-emerald-400">
                <CheckCircle2 size={12} strokeWidth={2.5} /> OVERALL: VERY POSITIVE
              </span>
            </div>

            <div className="space-y-4">
              <div className="p-3 bg-[#1A233D]/40 border border-[#202E45]/60 rounded-lg">
                <span className="text-[9px] font-mono font-bold text-emerald-400 uppercase tracking-widest block mb-1">Top Compliment (Reviews)</span>
                <p className="text-xs text-gray-300 italic font-sans">
                  "The atmosphere is sophisticated yet cozy. The staff seemed to know exactly what I needed before I even asked."
                </p>
                <span className="text-[9px] font-mono text-gray-500 uppercase mt-1.5 block">Categories: SERVICE, AMBIANCE • 5 Stars</span>
              </div>

              <div className="p-3 bg-[#1A233D]/40 border border-[#202E45]/60 rounded-lg">
                <div className="flex justify-between items-start mb-1">
                  <span className="text-[9px] font-mono font-bold text-amber-500 uppercase tracking-widest block">Needs Attention (Recent)</span>
                  <span className="text-[9px] font-mono text-gray-400">Tuesday, 21:12</span>
                </div>
                <p className="text-xs text-gray-300 italic font-sans">
                  "The wait time for the main course was slightly longer than expected on a Tuesday night, but the quality made up for it."
                </p>
                <span className="text-[9px] font-mono text-gray-500 uppercase mt-1.5 block">Categories: LATENCY • 4 Stars</span>

                {/* AI Draft Response Simulator */}
                <div className="mt-3.5 pt-3 border-t border-[#202E45]/40">
                  <button
                    onClick={handleGenerateReply}
                    disabled={isGeneratingDraft}
                    className="px-2.5 py-1 bg-[#E2B659]/10 hover:bg-[#E2B659]/20 text-[#E2B659] border border-[#E2B659]/30 text-[10px] font-mono font-semibold rounded cursor-pointer transition-colors flex items-center gap-1.5"
                  >
                    <MessageSquare size={10} />
                    <span>{isGeneratingDraft ? 'GENERATING DRAFT...' : 'GENERATE AI DRAFT RESPONSE'}</span>
                  </button>

                  {draftReply && (
                    <div className="mt-2.5 p-3 bg-gray-950 border border-[#202E45]/60 rounded text-[11px] text-gray-400 font-mono leading-relaxed relative">
                      <span className="absolute right-2 top-2 text-[8px] text-amber-500 font-bold uppercase tracking-wider">Draft Reply</span>
                      <p>{draftReply}</p>
                      <div className="mt-2 flex gap-1.5">
                        <button 
                          onClick={() => {
                            onTriggerAction('AI Reply Approved & Posted');
                            setDraftReply('');
                          }}
                          className="px-2 py-0.5 bg-emerald-500 hover:bg-emerald-600 text-black font-bold text-[9px] rounded"
                        >
                          APPROVE & SEND
                        </button>
                        <button 
                          onClick={() => setDraftReply('')}
                          className="px-2 py-0.5 bg-red-950 text-red-400 hover:bg-red-900 text-[9px] rounded"
                        >
                          DISCARD
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="pt-2"></div>
        </div>
      </div>
    </div>
  );
}
