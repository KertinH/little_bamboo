import { useState, useRef, useEffect } from 'react';
import { generateText, tool } from 'ai';
import { createOpenAI } from '@ai-sdk/openai';
import { z } from 'zod';
import { Sparkles, Send, X, Bot, User } from 'lucide-react';

interface AIArchitectProps {
  onUpdateParams: (params: any) => void;
  onUpdateShader: (shaders: { vertexShader?: string, fragmentShader?: string }) => void;
  currentParams: any;
}

export default function AIArchitect({ onUpdateParams, onUpdateShader, currentParams }: AIArchitectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<{ role: 'user' | 'assistant', content: string }[]>([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const handleSend = async () => {
    if (!input.trim() || isLoading) return;

    const userMsg = input;
    setInput('');
    setMessages(prev => [...prev, { role: 'user', content: userMsg }]);
    setIsLoading(true);

    try {
      const openai = createOpenAI({
        baseURL: 'https://api.youware.com/public/v1/ai',
        apiKey: 'sk-YOUWARE'
      });

      const config = (globalThis as any).ywConfig?.ai_config?.ai_architect;
      
      const tools = {
        updateParams: tool({
          description: 'Update engine parameters (grid, density, thickness, baseSize, scatterPower)',
          parameters: z.object({
            grid: z.number().min(100).max(400).optional(),
            density: z.number().min(1).max(10).optional(),
            thickness: z.number().min(10).max(150).optional(),
            baseSize: z.number().min(0.1).max(5.0).optional(),
            scatterPower: z.number().min(0).max(200).optional(),
          }),
          execute: async (args) => {
            onUpdateParams(args);
            return `Parameters updated: ${JSON.stringify(args)}`;
          },
        }),
        updateShader: tool({
          description: 'Rewrite the Vertex or Fragment shader GLSL code. ONLY use this if you are sure about the GLSL syntax.',
          parameters: z.object({
            vertexShader: z.string().optional().describe('The new vertex shader code'),
            fragmentShader: z.string().optional().describe('The new fragment shader code'),
          }),
          execute: async (args) => {
            onUpdateShader(args);
            return `Shaders updated.`;
          },
        }),
      };

      const result = await generateText({
        model: openai(config?.model || 'deepseek-v3'),
        messages: [
          { role: 'system', content: config?.system_prompt || 'You are an AI Architect.' },
          ...messages.map(m => ({ role: m.role, content: m.content })),
          { role: 'user', content: userMsg }
        ],
        tools: tools,
        maxSteps: 5, // Allow multi-step reasoning
      });

      setMessages(prev => [...prev, { role: 'assistant', content: result.text }]);

    } catch (error: any) {
      console.error("AI Error:", error);
      setMessages(prev => [...prev, { role: 'assistant', content: `Error: ${error.message}` }]);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <>
      {/* Floating Button */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        className={`
          absolute bottom-8 right-8 w-14 h-14 rounded-full 
          bg-gradient-to-r from-[#00ff88] to-[#00ccff] 
          flex items-center justify-center shadow-[0_0_20px_rgba(0,255,136,0.5)]
          hover:scale-110 transition-transform z-[70]
          ${isOpen ? 'rotate-45' : 'rotate-0'}
        `}
      >
        {isOpen ? <PlusIcon className="rotate-45" /> : <Sparkles size={24} color="#000" />}
      </button>

      {/* Chat Window */}
      <div 
        className={`
          absolute bottom-24 right-8 w-96 h-[500px] 
          bg-[#08080a]/95 border border-[#333] rounded-xl 
          backdrop-blur-md z-[70] flex flex-col overflow-hidden
          transition-all duration-300 origin-bottom-right
          ${isOpen ? 'scale-100 opacity-100' : 'scale-0 opacity-0 pointer-events-none'}
        `}
      >
        {/* Header */}
        <div className="p-4 border-b border-[#333] bg-[#111]/50 flex justify-between items-center">
          <div className="flex items-center gap-2">
            <Bot size={18} className="text-[#00ff88]" />
            <span className="font-bold text-white">AI Architect</span>
          </div>
          <button onClick={() => setIsOpen(false)} className="text-[#666] hover:text-white">
            <X size={18} />
          </button>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 scrollbar-thin scrollbar-thumb-[#333]">
          {messages.length === 0 && (
            <div className="text-center text-[#666] text-sm mt-10">
              <p>我是您的 AI 架构师。</p>
              <p className="mt-2">我可以帮您调整参数，甚至重写 Shader 代码来实现全新的视觉效果。</p>
              <p className="mt-4 text-xs">试着说："让粒子像龙卷风一样旋转"</p>
            </div>
          )}
          {messages.map((m, i) => (
            <div key={i} className={`flex gap-3 ${m.role === 'user' ? 'flex-row-reverse' : ''}`}>
              <div className={`
                w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0
                ${m.role === 'user' ? 'bg-[#333]' : 'bg-[#00ff88]/20'}
              `}>
                {m.role === 'user' ? <User size={14} /> : <Bot size={14} className="text-[#00ff88]" />}
              </div>
              <div className={`
                p-3 rounded-lg text-sm max-w-[80%]
                ${m.role === 'user' ? 'bg-[#333] text-white' : 'bg-[#1a1a1a] text-[#ccc] border border-[#333]'}
              `}>
                {m.content}
              </div>
            </div>
          ))}
          {isLoading && (
            <div className="flex gap-3">
              <div className="w-8 h-8 rounded-full bg-[#00ff88]/20 flex items-center justify-center">
                <Bot size={14} className="text-[#00ff88]" />
              </div>
              <div className="p-3 rounded-lg bg-[#1a1a1a] border border-[#333] flex gap-1">
                <div className="w-2 h-2 bg-[#00ff88] rounded-full animate-bounce" />
                <div className="w-2 h-2 bg-[#00ff88] rounded-full animate-bounce delay-75" />
                <div className="w-2 h-2 bg-[#00ff88] rounded-full animate-bounce delay-150" />
              </div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Input */}
        <div className="p-4 border-t border-[#333] bg-[#111]/50">
          <div className="flex gap-2">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSend()}
              placeholder="输入指令..."
              className="flex-1 bg-[#222] border border-[#444] rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-[#00ff88]"
            />
            <button 
              onClick={handleSend}
              disabled={isLoading || !input.trim()}
              className="p-2 bg-[#00ff88] rounded-lg text-black hover:bg-[#00ccff] transition-colors disabled:opacity-50"
            >
              <Send size={18} />
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

function PlusIcon({ className }: { className?: string }) {
  return (
    <svg 
      width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" 
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}
    >
      <line x1="12" y1="5" x2="12" y2="19"></line>
      <line x1="5" y1="12" x2="19" y2="12"></line>
    </svg>
  );
}
