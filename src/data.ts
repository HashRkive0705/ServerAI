import { Order, Reservation, Guest, WaitlistItem, MenuItem, InventoryItem, Staff, AIInsight } from './types';

export const initialOrders: Order[] = [
  {
    id: 'ORD-8842',
    customerName: 'Aarav Sharma',
    tableNo: 'Table 4',
    waiterName: 'Elena G.',
    items: [
      { name: 'Hyderabadi Chicken Biryani', price: 550, quantity: 2 },
      { name: 'Garlic Butter Naan', price: 90, quantity: 4 },
      { name: 'Paneer Tikka Masala', price: 420, quantity: 1 },
      { name: 'Mango Lassi', price: 120, quantity: 3 }
    ],
    status: 'Preparing',
    total: 1960,
    time: '19:15',
    paymentStatus: 'Unpaid',
    paymentMethod: 'Credit Card',
    specialInstructions: 'Make the Biryani double spicy. Naan should be extra crisp. Please serve lassis with the appetizers.',
    timeline: {
      received: '19:15',
      preparing: '19:22'
    }
  },
  {
    id: 'ORD-8841',
    customerName: 'Siddharth Mehta',
    tableNo: 'Table 7',
    waiterName: 'Sasha K.',
    items: [
      { name: 'Butter Chicken', price: 480, quantity: 2 },
      { name: 'Tandoori Roti', price: 60, quantity: 4 },
      { name: 'Dal Makhani', price: 380, quantity: 1 }
    ],
    status: 'Ready',
    total: 1460,
    time: '18:50',
    paymentStatus: 'Paid',
    paymentMethod: 'Tap to Pay (Visa)',
    specialInstructions: 'Butter chicken mild, extra butter on Dal Makhani.',
    timeline: {
      received: '18:50',
      preparing: '18:55',
      ready: '19:12'
    }
  },
  {
    id: 'ORD-8843',
    customerName: 'Meera Nair',
    tableNo: 'Table 2',
    waiterName: 'Elena G.',
    items: [
      { name: 'Paneer Butter Masala', price: 410, quantity: 1 },
      { name: 'Basmati Rice', price: 150, quantity: 1 },
      { name: 'Gulab Jamun', price: 160, quantity: 2 }
    ],
    status: 'Pending',
    total: 880,
    time: '19:35',
    paymentStatus: 'Unpaid',
    specialInstructions: 'Desert served hot, at the end of meal.',
    timeline: {
      received: '19:35'
    }
  },
  {
    id: 'ORD-8839',
    customerName: 'David Miller',
    tableNo: 'Table 11',
    waiterName: 'Marco R.',
    items: [
      { name: 'Truffle Mushroom Risotto', price: 620, quantity: 1 },
      { name: 'Chardonnay (Glass)', price: 350, quantity: 2 }
    ],
    status: 'Served',
    total: 1320,
    time: '18:10',
    paymentStatus: 'Paid',
    paymentMethod: 'Amex Platinum',
    timeline: {
      received: '18:10',
      preparing: '18:15',
      ready: '18:32',
      served: '18:35'
    }
  },
  {
    id: 'ORD-8840',
    customerName: 'Ananya Roy',
    tableNo: 'Table 9',
    waiterName: 'Sasha K.',
    items: [
      { name: 'Masala Dosa', price: 290, quantity: 2 },
      { name: 'Filter Coffee', price: 90, quantity: 2 }
    ],
    status: 'Served',
    total: 760,
    time: '18:30',
    paymentStatus: 'Paid',
    paymentMethod: 'UPI Pay',
    timeline: {
      received: '18:30',
      preparing: '18:35',
      ready: '18:48',
      served: '18:52'
    }
  }
];

export const initialReservations: Reservation[] = [
  {
    id: 'RES-0101',
    guestName: 'Elena Rodriguez',
    time: '18:45',
    partySize: 4,
    tableNo: 'Table 3',
    status: 'Seated',
    phone: '+1 (555) 234-5678',
    notes: 'Celebrating 5th anniversary. Prefers quiet corner table.'
  },
  {
    id: 'RES-0102',
    guestName: 'David Chen',
    time: '19:00',
    partySize: 2,
    tableNo: 'Table 7',
    status: 'Seated',
    phone: '+1 (555) 987-6543',
    notes: 'Allergies: Shellfish. First time dining.'
  },
  {
    id: 'RES-0103',
    guestName: 'The Thompson Group',
    time: '19:30',
    partySize: 8,
    tableNo: 'Table 12',
    status: 'Expected',
    phone: '+1 (555) 456-7890',
    notes: 'Corporate dinner. Requires presentation screen if available.'
  },
  {
    id: 'RES-0104',
    guestName: 'Liam O’Connor',
    time: '20:15',
    partySize: 3,
    tableNo: 'Table 5',
    status: 'Expected',
    phone: '+1 (555) 321-0987',
    notes: 'High-profile food blogger. Give premium table and complimentary chef’s special dessert.'
  },
  {
    id: 'RES-0105',
    guestName: 'Priya Patel',
    time: '20:30',
    partySize: 5,
    tableNo: 'Table 2',
    status: 'Expected',
    phone: '+1 (555) 789-0123',
    notes: 'Requires high chair for kid.'
  },
  {
    id: 'RES-0106',
    guestName: 'Marcus Aurelius',
    time: '18:00',
    partySize: 2,
    tableNo: 'Table 1',
    status: 'Cancelled',
    phone: '+1 (555) 111-2222',
    notes: 'Cancelled due to flight delays.'
  }
];

export const initialGuests: Guest[] = [
  {
    id: 'GST-9921',
    name: 'Aarav Sharma',
    phone: '+91 98765 43210',
    email: 'aarav.sharma@gmail.com',
    visits: 42,
    avgSpend: 3100,
    tier: 'VIP',
    preferences: ['Extra Spicy Biryani', 'Premium Window Seating', 'Dislikes Cloves'],
    lastVisit: 'Yesterday'
  },
  {
    id: 'GST-8845',
    name: 'Elena Rodriguez',
    phone: '+1 (555) 234-5678',
    email: 'elena.r@rodco.org',
    visits: 28,
    avgSpend: 4200,
    tier: 'Platinum',
    preferences: ['Dry White Wine', 'Corner Tables', 'No cilantro'],
    lastVisit: '2 days ago'
  },
  {
    id: 'GST-7712',
    name: 'David Chen',
    phone: '+1 (555) 987-6543',
    email: 'dchen@techventure.vc',
    visits: 19,
    avgSpend: 3800,
    tier: 'Gold',
    preferences: ['Gluten-Free options', 'Express Service', 'Sparkling water'],
    lastVisit: '5 days ago'
  },
  {
    id: 'GST-4522',
    name: 'Amara Walker',
    phone: '+44 7700 900077',
    email: 'amara@walkerdesign.io',
    visits: 8,
    avgSpend: 2500,
    tier: 'Regular',
    preferences: ['Vegan menu', 'Soya milk coffee'],
    lastVisit: '1 week ago'
  },
  {
    id: 'GST-1209',
    name: 'Sarah Jenkins',
    phone: '+1 (555) 888-9999',
    email: 'sarah.jenk@edu.org',
    visits: 35,
    avgSpend: 3450,
    tier: 'Platinum',
    preferences: ['Loves Truffles', 'Spicy foods', 'Window Seat'],
    lastVisit: '3 days ago'
  }
];

export const initialWaitlist: WaitlistItem[] = [
  {
    id: 'WLT-01',
    name: 'Vikram Seth',
    size: 2,
    timeAdded: '19:10',
    estWaitTime: 15,
    status: 'Waiting',
    notes: 'Bar seating is fine.',
    phone: '+91 91234 56789'
  },
  {
    id: 'WLT-02',
    name: 'Kavita Iyer',
    size: 4,
    timeAdded: '18:55',
    estWaitTime: 5,
    status: 'Notified',
    notes: 'Need wheelchair access.',
    phone: '+91 92345 67890'
  },
  {
    id: 'WLT-03',
    name: 'The Kapoor Family',
    size: 6,
    timeAdded: '19:20',
    estWaitTime: 35,
    status: 'Waiting',
    notes: 'Prefer main dining area.',
    phone: '+91 93456 78901'
  },
  {
    id: 'WLT-04',
    name: 'Amitabh Sen',
    size: 2,
    timeAdded: '19:25',
    estWaitTime: 25,
    status: 'Waiting',
    phone: '+91 94567 89012'
  }
];

export const initialMenuItems: MenuItem[] = [
  {
    id: 'MNU-001',
    name: 'Butter Chicken',
    price: 480,
    description: 'Tender tandoori chicken simmered in a rich, creamy, spiced tomato and butter gravy. The ultimate North Indian comfort food.',
    category: 'Mains',
    isAvailable: true,
    image: 'https://images.unsplash.com/photo-1603894584373-5ac82b2ae398?auto=format&fit=crop&q=80&w=600',
    rating: 4.9,
    prepTime: 20
  },
  {
    id: 'MNU-002',
    name: 'Hyderabadi Chicken Biryani',
    price: 550,
    description: 'Fragrant long-grain basmati rice layered with marinated spiced chicken, fresh mint, cilantro, and saffron. Slow-cooked to perfection in handis.',
    category: 'Mains',
    isAvailable: true,
    image: 'https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?auto=format&fit=crop&q=80&w=600',
    rating: 4.8,
    prepTime: 25
  },
  {
    id: 'MNU-003',
    name: 'Paneer Butter Masala',
    price: 410,
    description: 'Fresh cubes of soft cottage cheese cooked in a rich, sweet, and mildly spiced tomato sauce finished with cream.',
    category: 'Mains',
    isAvailable: true,
    image: 'https://images.unsplash.com/photo-1631452180519-c014fe946bc7?auto=format&fit=crop&q=80&w=600',
    rating: 4.7,
    prepTime: 15
  },
  {
    id: 'MNU-004',
    name: 'Garlic Butter Naan',
    price: 90,
    description: 'Leavened clay-oven bread loaded with fresh minced garlic and coriander, brushed with warm butter.',
    category: 'Appetizers',
    isAvailable: true,
    image: 'https://images.unsplash.com/photo-1601050690597-df056fb4ce78?auto=format&fit=crop&q=80&w=600',
    rating: 4.9,
    prepTime: 8
  },
  {
    id: 'MNU-005',
    name: 'Masala Dosa',
    price: 290,
    description: 'Crispy fermented rice and lentil crepe stuffed with a spiced, savory potato mash. Served with fresh coconut chutney and sambar.',
    category: 'Appetizers',
    isAvailable: true,
    image: 'https://images.unsplash.com/photo-1668236543090-82eba5ee5976?auto=format&fit=crop&q=80&w=600',
    rating: 4.6,
    prepTime: 12
  },
  {
    id: 'MNU-006',
    name: 'Dal Makhani',
    price: 380,
    description: 'Slow-cooked black lentils and kidney beans cooked overnight on charcoal, finished with fresh butter and double cream.',
    category: 'Mains',
    isAvailable: true,
    image: 'https://images.unsplash.com/photo-1546833999-b9f581a1996d?auto=format&fit=crop&q=80&w=600',
    rating: 4.7,
    prepTime: 15
  },
  {
    id: 'MNU-007',
    name: 'Gulab Jamun',
    price: 160,
    description: 'Deep-fried golden milk-solid dumplings soaked in warm cardamom and rose water sugar syrup.',
    category: 'Desserts',
    isAvailable: false, // Out of stock shown in screenshots!
    image: 'https://images.unsplash.com/photo-1589301760014-d929f3979dbc?auto=format&fit=crop&q=80&w=600',
    rating: 4.8,
    prepTime: 10
  },
  {
    id: 'MNU-008',
    name: 'Mango Lassi',
    price: 120,
    description: 'A cooling, sweet and creamy yogurt shake blended with fresh Alphonso mango pulp and saffron.',
    category: 'Beverages',
    isAvailable: true,
    image: 'https://images.unsplash.com/photo-1541658016709-82535e94bc69?auto=format&fit=crop&q=80&w=600',
    rating: 4.9,
    prepTime: 5
  }
];

export const initialInventory: InventoryItem[] = [
  {
    id: 'INV-001',
    name: 'Basmati Rice',
    currentStock: 15,
    minStock: 50,
    unit: 'kg',
    category: 'Dry Goods',
    status: 'Critical',
    pricePerUnit: 120
  },
  {
    id: 'INV-002',
    name: 'Fresh Paneer',
    currentStock: 8,
    minStock: 25,
    unit: 'kg',
    category: 'Dairy',
    status: 'Low Stock',
    pricePerUnit: 350
  },
  {
    id: 'INV-003',
    name: 'Pure Desi Ghee',
    currentStock: 45,
    minStock: 30,
    unit: 'L',
    category: 'Spices & Oils',
    status: 'In Stock',
    pricePerUnit: 720
  },
  {
    id: 'INV-004',
    name: 'Fresh Chicken (Boneless)',
    currentStock: 65,
    minStock: 40,
    unit: 'kg',
    category: 'Fresh Produce',
    status: 'In Stock',
    pricePerUnit: 280
  },
  {
    id: 'INV-005',
    name: 'Fresh Cream',
    currentStock: 0,
    minStock: 15,
    unit: 'L',
    category: 'Dairy',
    status: 'Out of Stock',
    pricePerUnit: 180
  },
  {
    id: 'INV-006',
    name: 'Fresh Tomatoes',
    currentStock: 38,
    minStock: 30,
    unit: 'kg',
    category: 'Fresh Produce',
    status: 'In Stock',
    pricePerUnit: 50
  },
  {
    id: 'INV-007',
    name: 'Kashmiri Red Chili Powder',
    currentStock: 6,
    minStock: 10,
    unit: 'kg',
    category: 'Spices & Oils',
    status: 'Low Stock',
    pricePerUnit: 450
  }
];

export const initialStaff: Staff[] = [
  {
    id: 'STF-01',
    name: 'Marco Rossi',
    role: 'Head Chef',
    status: 'ON SHIFT',
    section: 'Kitchen Core',
    avatar: 'https://images.unsplash.com/photo-1577219491135-ce391730fb2c?auto=format&fit=crop&q=80&w=150'
  },
  {
    id: 'STF-02',
    name: 'Elena G.',
    role: 'Senior Server',
    status: 'ON SHIFT',
    section: 'Patio & Section A',
    avatar: 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?auto=format&fit=crop&q=80&w=150'
  },
  {
    id: 'STF-03',
    name: 'Sasha K.',
    role: 'Mixologist',
    status: 'ON SHIFT',
    section: 'Lounge Bar',
    avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&q=80&w=150'
  },
  {
    id: 'STF-04',
    name: 'Julian V.',
    role: 'General Manager',
    status: 'ON SHIFT',
    section: 'All Floor',
    avatar: 'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?auto=format&fit=crop&q=80&w=150'
  },
  {
    id: 'STF-05',
    name: 'Vikram Chawla',
    role: 'Sous Chef',
    status: 'ON SHIFT',
    section: 'Tandoor & Grill',
    avatar: 'https://images.unsplash.com/photo-1560250097-0b93528c311a?auto=format&fit=crop&q=80&w=150'
  },
  {
    id: 'STF-06',
    name: 'Priya Sen',
    role: 'Hostess',
    status: 'ON SHIFT',
    section: 'Reception Front',
    avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&q=80&w=150'
  }
];

export const initialInsights: AIInsight[] = [
  {
    id: 'INS-01',
    title: 'Predicted Friday Evening Rush',
    description: 'Our neural forecasting engine predicts a 15% surge in footfall between 7:30 PM and 9:00 PM this Friday.',
    impact: 'Potential table turn optimization +8m',
    category: 'staffing'
  },
  {
    id: 'INS-02',
    title: 'Pre-Prep Recommendation',
    description: 'Demand for Chicken Biryani is modeled to be 24% higher than usual based on local events and historical Friday patterns. Recommend prep-stage scaling.',
    impact: 'Reduces cook-to-table latency by 12 mins',
    category: 'efficiency'
  },
  {
    id: 'INV-03',
    title: 'Truffle Oil Sourcing Optimization',
    description: 'Current consumption indicates low stock, with price trending up by 8% next week. Suggest securing purchase order today.',
    impact: 'Saves ~$120 on replenishment',
    category: 'inventory'
  }
];
