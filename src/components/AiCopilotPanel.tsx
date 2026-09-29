import React, { useState, useRef, useEffect } from 'react';
import { Sparkles, Send, X, ArrowRight, User, Cpu, Flame, Package, AlertCircle } from 'lucide-react';

interface AiCopilotPanelProps {
  onClose: () => void;
  onNavigate: (tab: string) => void;
  onTriggerSimulateRush: () => void;
  onTriggerProcure: () => void;
}

export default function AiCopilotPanel({
  onClose,
  onNavigate,
  onTriggerSimulateRush,
  onTriggerProcure
}: AiCopilotPanelProps) {
  const [messages, setMessages] = useState<{ sender: 'user' | 'system'; text: string; time: string }[]>([
    {
      sender: 'system',
      text: "Good evening, Julian. I've updated the weekend predictive models. We anticipate a 15% surge this Friday. How can I optimize your shift operations tonight?",
      time: '19:25'
    }
  ]);
  const [input, setInput] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim()) return;

    const userMsg = input.trim();
    const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    setMessages(prev => [...prev, { sender: 'user', text: userMsg, time: timeStr }]);
    setInput('');

    // Local AI trigger logic matching keywords
    setTimeout(() => {
      let reply = "I am processing your query across active order logs, seating manifests, and ingredient levels. I recommend checking the Intelligence Suite for a full breakdown.";
      const lower = userMsg.toLowerCase();

      if (lower.includes('stock') || lower.includes('basmati') || lower.includes('inventory')) {
        reply = "Alert: Basmati Rice is at 15kg (Safety Limit: 50kg) and Fresh Cream is out of stock. I recommend triggering central procurement replenishment immediately.";
      } else if (lower.includes('forecast') || lower.includes('weekend') || lower.includes('predictive')) {
        reply = "Neural prediction: Friday evening holds an 88% rush probability around 7:30 PM. I suggest pre-prepping 24% extra Chicken Biryani and adding a server for Patio Section A.";
      } else if (lower.includes('review') || lower.includes('sentiment') || lower.includes('reply')) {
        reply = "Review sentiment is currently at 4.9/5. To respond to the Tuesday latency review, I've drafted an automated response: 'Thank you for your valuable feedback. Our AI Floor Allocator is deploying extra kitchen-runners starting next Tuesday.'";
      } else if (lower.includes('seated') || lower.includes('waitlist') || lower.includes('tables')) {
        reply = "Floor view status: 8 out of 14 tables are seated. There are 4 active parties in the walk-in waitlist queue. I suggest allocating Table 5 to Vikram Seth's party.";
      }

      setMessages(prev => [...prev, { sender: 'system', text: reply, time: timeStr }]);
    }, 1000);
  };

  const suggestions = [
    { text: 'Check critical inventory levels', action: 'inventory' },
    { text: 'Show Friday staffing forecast', action: 'intelligence' },
    { text: 'How is our customer retention?', action: 'guests' }
  ];

  return (
    <div id="ai_copilot_sidebar" className="w-80 bg-[#081A15] border-l border-[#285044]/80 flex flex-col justify-between h-screen sticky top-0 shrink-0 z-30 select-none shadow-2xl">
      {/* Copilot Header */}
      <div className="p-5 border-b border-[#285044]/40 flex justify-between items-center bg-[#0B241D]">
        <div className="flex items-center gap-2">
          <span className="p-1.5 bg-[#E6B94F]/10 border border-[#E6B94F]/25 text-[#E6B94F] rounded-lg">
            <Sparkles size={16} className="animate-spin-slow" />
          </span>
          <div>
            <h3 className="font-sans font-bold text-white text-sm">ServeAI Assistant</h3>
            <span className="text-[9px] font-mono text-[#E6B94F] uppercase tracking-wider block">Neural Floor Copilot</span>
          </div>
        </div>

        <button 
          onClick={onClose}
          className="text-gray-400 hover:text-white transition-colors cursor-pointer"
          title="Close Copilot"
        >
          <X size={16} />
        </button>
      </div>

      {/* Messages Stream */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 custom-scrollbar">
        {messages.map((msg, idx) => {
          const isSystem = msg.sender === 'system';
          return (
            <div key={idx} className={`flex gap-2.5 ${isSystem ? 'justify-start' : 'justify-end'}`}>
              {isSystem && (
                <span className="w-6 h-6 rounded-lg bg-[#E6B94F]/15 text-[#E6B94F] flex items-center justify-center shrink-0">
                  <Cpu size={12} />
                </span>
              )}
              <div className="space-y-1 max-w-[210px]">
                <div className={`p-3 rounded-2xl text-xs leading-relaxed ${
                  isSystem 
                    ? 'bg-[#123127] text-gray-200 rounded-tl-none border border-[#285044]/40' 
                    : 'bg-[#E6B94F] text-[#0A211B] font-medium rounded-tr-none'
                }`}>
                  <p>{msg.text}</p>
                </div>
                <span className="text-[8px] font-mono text-gray-500 block px-1">{msg.time}</span>
              </div>
            </div>
          );
        })}
        <div ref={scrollRef} />
      </div>

      {/* Suggestion Shortcuts & Quick Triggers */}
      <div className="p-4 bg-[#071712] border-t border-[#285044]/40 space-y-4">
        <div className="space-y-1.5">
          <span className="text-[9px] font-mono text-gray-500 uppercase tracking-wider block">Quick Operations</span>
          <div className="flex gap-1.5 overflow-x-auto custom-scrollbar pb-1">
            <button
              onClick={onTriggerSimulateRush}
              className="px-2.5 py-1 bg-[#1C160F] border border-[#3E2F1F] text-[#E6B94F] hover:bg-[#E6B94F] hover:text-[#0A211B] text-[9px] font-mono font-bold rounded-lg cursor-pointer transition-all shrink-0 flex items-center gap-1"
            >
              <Flame size={10} />
              <span>SIMULATE RUSH</span>
            </button>
            <button
              onClick={onTriggerProcure}
              className="px-2.5 py-1 bg-[#1B4035] border border-[#285044] text-white hover:bg-white hover:text-black text-[9px] font-mono font-bold rounded-lg cursor-pointer transition-all shrink-0 flex items-center gap-1"
            >
              <Package size={10} />
              <span>PROCURE STOCKS</span>
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <span className="text-[9px] font-mono text-gray-500 uppercase tracking-wider block">Suggested Prompts</span>
          <div className="space-y-1">
            {suggestions.map((s, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  setInput(s.text);
                  onNavigate(s.action);
                }}
                className="w-full text-left p-2 bg-[#123127]/60 hover:bg-[#16382E] border border-[#285044]/40 rounded-lg text-[10px] font-sans text-gray-400 hover:text-white cursor-pointer transition-colors flex items-center justify-between"
              >
                <span>{s.text}</span>
                <ArrowRight size={10} className="text-gray-500" />
              </button>
            ))}
          </div>
        </div>

        {/* Input Bar */}
        <form onSubmit={handleSend} className="flex gap-2 pt-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask ServeAI to draft, analyze, optimize..."
            className="flex-1 bg-[#102A24] border border-[#285044] rounded-lg px-3 py-1.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-[#E6B94F]"
          />
          <button
            type="submit"
            className="p-1.5 bg-[#E6B94F] hover:bg-[#C99B35] text-black rounded-lg cursor-pointer transition-colors"
          >
            <Send size={14} />
          </button>
        </form>
      </div>
    </div>
  );
}
