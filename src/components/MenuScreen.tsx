import React, { useState } from 'react';
import { BookOpen, Plus, Search, HelpCircle, Edit2, Check, X, Eye, EyeOff, Star } from 'lucide-react';
import { InventoryItem, MenuItem } from '../types';
import RecipeEditor from './RecipeEditor';

interface MenuScreenProps {
  menuItems: MenuItem[];
  inventory: InventoryItem[];
  restaurantId: string | null | undefined;
  onAddMenuItem: (item: Omit<MenuItem, 'id'>) => void;
  onToggleAvailability: (id: string) => void;
  onUpdatePrice: (id: string, newPrice: number) => void;
}

export default function MenuScreen({
  menuItems,
  inventory,
  restaurantId,
  onAddMenuItem,
  onToggleAvailability,
  onUpdatePrice
}: MenuScreenProps) {
  const [activeCategory, setActiveCategory] = useState<'All' | 'Appetizers' | 'Mains' | 'Desserts' | 'Beverages'>('All');
  const [searchQuery, setSearchQuery] = useState('');
  
  // Pricing edit local states
  const [editingItemId, setEditingItemId] = useState<string>('');
  const [editPrice, setEditPrice] = useState<string>('');

  // Form State
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [name, setName] = useState('');
  const [price, setPrice] = useState(350);
  const [category, setCategory] = useState<MenuItem['category']>('Mains');
  const [description, setDescription] = useState('');
  const [image, setImage] = useState('');
  const [prepTime, setPrepTime] = useState(15);

  const filteredItems = menuItems.filter(item => {
    const matchesCategory = activeCategory === 'All' || item.category === activeCategory;
    const matchesSearch = item.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
                          item.description.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesCategory && matchesSearch;
  });

  const handlePriceSave = (itemId: string) => {
    const numPrice = Number(editPrice);
    if (!isNaN(numPrice) && numPrice > 0) {
      onUpdatePrice(itemId, numPrice);
    }
    setEditingItemId('');
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name || !description) return;
    
    // Choose fallback Unsplash food image depending on category
    let finalImage = image;
    if (!finalImage) {
      if (category === 'Appetizers') finalImage = 'https://images.unsplash.com/photo-1601050690597-df056fb4ce78?auto=format&fit=crop&q=80&w=600';
      else if (category === 'Mains') finalImage = 'https://images.unsplash.com/photo-1603894584373-5ac82b2ae398?auto=format&fit=crop&q=80&w=600';
      else if (category === 'Desserts') finalImage = 'https://images.unsplash.com/photo-1589301760014-d929f3979dbc?auto=format&fit=crop&q=80&w=600';
      else finalImage = 'https://images.unsplash.com/photo-1541658016709-82535e94bc69?auto=format&fit=crop&q=80&w=600';
    }

    onAddMenuItem({
      name,
      price: Number(price),
      description,
      category,
      isAvailable: true,
      image: finalImage,
      rating: 4.8,
      prepTime: Number(prepTime)
    });

    // Reset Form
    setName('');
    setPrice(350);
    setDescription('');
    setImage('');
    setIsFormOpen(false);
  };

  return (
    <div id="menu_screen" className="space-y-8 animate-fade-in p-8 selection:bg-[#E6B94F] selection:text-black">
      {/* Header Panel */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1.5 bg-[#E6B94F]/10 border border-[#E6B94F]/20 text-[#E6B94F] rounded-lg">
              <BookOpen size={18} />
            </span>
            <span className="font-mono text-xs font-bold text-[#E6B94F] uppercase tracking-wider">Culinary Index</span>
          </div>
          <h2 className="font-sans text-2xl font-bold text-white tracking-tight mt-1.5">
            Menu Management
          </h2>
          <p className="text-sm text-gray-400 mt-1">
            Maintain recipes, tweak prices, and toggle out-of-stock items in real-time.
          </p>
        </div>

        <button 
         onClick={() => setIsFormOpen(true)}
          className="px-4 py-2 bg-[#E6B94F] hover:bg-[#C99B35] text-black text-xs font-mono font-bold rounded-lg flex items-center gap-2 cursor-pointer transition-colors shadow-lg"
        >
          <Plus size={14} strokeWidth={3} />
          <span>ADD NEW ITEM</span>
        </button>
      </div>

      {restaurantId && <RecipeEditor restaurantId={restaurantId} menuItems={menuItems} inventory={inventory} />}

      {/* Add Menu Item Modal Form */}
      {isFormOpen && (
       <div className="fixed inset-0 z-[9999] bg-black/80 flex items-center justify-center p-4">
          <div className="bg-[#0D2821] border border-[#285044] rounded-2xl w-full max-w-lg p-6 space-y-4 shadow-2xl">
            <h3 className="font-sans font-bold text-white text-base tracking-tight flex items-center gap-2 border-b border-[#285044]/60 pb-3">
              <BookOpen size={16} className="text-[#E6B94F]" /> Catalog New Culinary Item
            </h3>

            <form onSubmit={handleFormSubmit} className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-mono text-gray-400 uppercase tracking-wider mb-1.5">Dish Title</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Garlic Naan"
                    className="w-full bg-[#123127] border border-[#285044] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E6B94F]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-mono text-gray-400 uppercase tracking-wider mb-1.5">Base Price (₹)</label>
                  <input
                    type="number"
                    required
                    value={price}
                    onChange={(e) => setPrice(Number(e.target.value))}
                    className="w-full bg-[#123127] border border-[#285044] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E6B94F]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-mono text-gray-400 uppercase tracking-wider mb-1.5">Category</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as MenuItem['category'])}
                    className="w-full bg-[#123127] border border-[#285044] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E6B94F]"
                  >
                    <option value="Appetizers">Appetizers</option>
                    <option value="Mains">Mains</option>
                    <option value="Desserts">Desserts</option>
                    <option value="Beverages">Beverages</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-mono text-gray-400 uppercase tracking-wider mb-1.5">Prep Time (mins)</label>
                  <input
                    type="number"
                    required
                    value={prepTime}
                    onChange={(e) => setPrepTime(Number(e.target.value))}
                    className="w-full bg-[#123127] border border-[#285044] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E6B94F]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-mono text-gray-400 uppercase tracking-wider mb-1.5">Unsplash Image URL (Optional)</label>
                <input
                  type="url"
                  value={image}
                  onChange={(e) => setImage(e.target.value)}
                  placeholder="Leave blank for automatic premium placeholder image"
                  className="w-full bg-[#123127] border border-[#285044] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E6B94F]"
                />
              </div>

              <div>
                <label className="block text-[10px] font-mono text-gray-400 uppercase tracking-wider mb-1.5">Sensory Description & Allergen Cues</label>
                <textarea
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Tender tandoori chicken simmered in a rich, creamy, spiced tomato gravy..."
                  className="w-full h-20 bg-[#123127] border border-[#285044] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E6B94F] resize-none"
                />
              </div>

              <div className="flex gap-2.5 pt-2">
                <button
                  type="submit"
                  className="flex-1 bg-[#E6B94F] hover:bg-[#C99B35] text-black font-semibold text-xs font-mono py-2.5 rounded-lg cursor-pointer transition-colors text-center"
                >
                  SAVE DISH
                </button>
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="px-4 bg-[#123127] hover:bg-[#1F4639] border border-[#285044] text-gray-400 hover:text-white font-mono text-xs rounded-lg cursor-pointer transition-colors"
                >
                  CANCEL
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Category Selection Filters and Search */}
      <div className="bg-[#123127] border border-[#285044]/60 p-4 rounded-xl flex flex-col md:flex-row justify-between gap-4">
        <div className="flex flex-wrap gap-1.5">
          {(['All', 'Appetizers', 'Mains', 'Desserts', 'Beverages'] as const).map((cat) => (
            <button
              key={cat}
              onClick={() => setActiveCategory(cat)}
              className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold border transition-colors cursor-pointer ${
                activeCategory === cat
                  ? 'bg-[#E6B94F] text-black border-[#E6B94F]'
                  : 'bg-[#153329]/60 text-gray-400 border-[#285044] hover:text-white hover:bg-[#153329]'
              }`}
            >
              {cat.toUpperCase()}
            </button>
          ))}
        </div>

        <div className="relative w-80">
          <span className="absolute left-3 top-2.5 text-gray-500">
            <Search size={14} />
          </span>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search menu recipes..."
            className="w-full bg-[#102A24]/80 border border-[#285044] rounded-lg py-1.5 pl-9 pr-3 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-[#E6B94F]"
          />
        </div>
      </div>

      {/* Grid of Dishes */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-6">
        {/* Render empty card for Add New Shortcut */}
        <button 
          onClick={() => setIsFormOpen(true)}
          className="bg-[#0A211B]/20 border-2 border-dashed border-[#285044]/80 hover:border-[#E6B94F]/60 hover:bg-[#123127]/20 p-6 rounded-2xl flex flex-col items-center justify-center h-[340px] text-center cursor-pointer group transition-all"
        >
          <span className="w-12 h-12 rounded-full bg-[#123127] border border-[#285044] flex items-center justify-center text-gray-400 group-hover:text-[#E6B94F] group-hover:border-[#E6B94F] mb-4 transition-colors">
            <Plus size={20} strokeWidth={2.5} />
          </span>
          <h4 className="font-sans font-bold text-white text-sm">Add New Menu Item</h4>
          <p className="text-xs text-gray-500 mt-1 max-w-[160px]">Create recipes, manage pricing, and sensory details.</p>
        </button>

        {filteredItems.map((item) => (
          <div 
            key={item.id} 
            className={`bg-[#123127]/90 border border-[#285044]/80 rounded-2xl overflow-hidden shadow-md flex flex-col justify-between h-[340px] transition-all group ${
              !item.isAvailable ? 'opacity-65' : ''
            }`}
          >
            {/* Header Image box */}
            <div className="relative h-36 w-full overflow-hidden shrink-0 border-b border-[#285044]/40">
              <img 
                src={item.image} 
                alt={item.name} 
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" 
                referrerPolicy="no-referrer"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#123127] via-transparent to-transparent"></div>
              
              {/* Category tag */}
              <span className="absolute top-3 left-3 bg-[#0A211B]/80 border border-[#285044]/60 text-gray-300 text-[8px] font-mono font-bold uppercase py-0.5 px-2 rounded-full">
                {item.category}
              </span>

              {/* Prep time tag */}
              <span className="absolute top-3 right-3 bg-[#0A211B]/80 border border-[#285044]/60 text-gray-300 text-[8px] font-mono font-bold py-0.5 px-2 rounded-full flex items-center gap-1">
                {item.prepTime}m prep
              </span>
            </div>

            {/* Content box */}
            <div className="p-4 flex-1 flex flex-col justify-between">
              <div>
                <div className="flex justify-between items-start gap-1">
                  <h4 className="font-sans font-bold text-white text-sm truncate max-w-[150px]" title={item.name}>{item.name}</h4>
                  
                  {/* Rating indicator */}
                  {item.rating && (
                    <span className="text-[10px] font-mono text-[#E6B94F] font-bold flex items-center gap-0.5 shrink-0">
                      <Star size={10} fill="#E6B94F" /> {item.rating}
                    </span>
                  )}
                </div>
                <p className="text-[10px] text-gray-400 font-sans leading-relaxed mt-1.5 line-clamp-2 h-7" title={item.description}>
                  {item.description}
                </p>
              </div>

              {/* Controls and Price editor */}
              <div className="border-t border-[#285044]/40 pt-3 mt-3 flex items-center justify-between">
                <div>
                  {editingItemId === item.id ? (
                    <div className="flex items-center gap-1 max-w-[90px]">
                      <span className="text-xs text-white font-mono">₹</span>
                      <input
                        type="text"
                        value={editPrice}
                        onChange={(e) => setEditPrice(e.target.value)}
                        className="w-14 bg-[#102A24] border border-[#285044] rounded px-1.5 py-0.5 text-xs text-white focus:outline-none focus:border-[#E6B94F] font-mono"
                      />
                      <button 
                        onClick={() => handlePriceSave(item.id)}
                        className="text-emerald-400 hover:text-emerald-300 font-mono text-xs cursor-pointer"
                      >
                        <Check size={12} strokeWidth={3} />
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-mono font-bold text-[#E6B94F]">₹{item.price}</span>
                      <button
                        onClick={() => {
                          setEditingItemId(item.id);
                          setEditPrice(String(item.price));
                        }}
                        className="text-gray-500 hover:text-white cursor-pointer transition-colors"
                        title="Edit Price"
                      >
                        <Edit2 size={10} />
                      </button>
                    </div>
                  )}
                </div>

                {/* Switch active/out of stock state */}
                <button
                  onClick={() => onToggleAvailability(item.id)}
                  className={`px-2.5 py-1 text-[9px] font-mono font-bold rounded cursor-pointer transition-colors flex items-center gap-1 border ${
                    item.isAvailable
                      ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400 hover:bg-emerald-500/15'
                      : 'bg-red-500/10 border-red-500/20 text-red-400 hover:bg-red-500/15'
                  }`}
                >
                  {item.isAvailable ? (
                    <>
                      <Eye size={10} />
                      <span>IN STOCK</span>
                    </>
                  ) : (
                    <>
                      <EyeOff size={10} />
                      <span>OUT OF STOCK</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
