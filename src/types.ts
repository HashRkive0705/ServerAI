export interface OrderItem {
  menuItemId?: string;
  name: string;
  price: number;
  quantity: number;
  completedAt?: string;
}

export interface Order {
  id: string;
  customerName: string;
  tableNo: string;
  waiterName: string;
  items: OrderItem[];
  status: 'Pending' | 'Preparing' | 'Ready' | 'Served' | 'Completed' | 'Cancelled';
  total: number;
  time: string;
  createdAt?: string;
  paymentStatus: 'Paid' | 'Unpaid' | 'Pending';
  paymentMethod?: string;
  specialInstructions?: string;
  timeline: {
    received: string;
    preparing?: string;
    ready?: string;
    served?: string;
  };
}

export interface Reservation {
  id: string;
  guestName: string;
  time: string;
  partySize: number;
  tableNo: string;
  status: 'Seated' | 'Expected' | 'Cancelled' | 'Completed';
  phone: string;
  notes?: string;
}

export interface Guest {
  id: string;
  name: string;
  phone: string;
  email: string;
  visits: number;
  avgSpend: number;
  tier: 'VIP' | 'Platinum' | 'Gold' | 'Regular';
  preferences: string[];
  lastVisit: string;
}

export interface WaitlistItem {
  id: string;
  name: string;
  size: number;
  timeAdded: string;
  estWaitTime: number; // in minutes
  status: 'Waiting' | 'Notified' | 'Seated' | 'Cancelled';
  notes?: string;
  phone: string;
}

export interface MenuItem {
  id: string;
  name: string;
  price: number;
  description: string;
  category: 'Appetizers' | 'Mains' | 'Desserts' | 'Beverages';
  isAvailable: boolean;
  image: string;
  rating?: number;
  prepTime: number; // in minutes
}

export interface InventoryItem {
  id: string;
  name: string;
  currentStock: number;
  minStock: number;
  unit: string;
  category: 'Dry Goods' | 'Fresh Produce' | 'Dairy' | 'Spices & Oils';
  status: 'Critical' | 'Low Stock' | 'In Stock' | 'Out of Stock';
  pricePerUnit: number;
}

export interface PendingPurchase {
  id: string;
  inventory_item_id: string;
  supplier: string;
  quantity: number;
}

export interface Staff {
  id: string;
  name: string;
  role: string;
  status: 'ON SHIFT' | 'OFF SHIFT';
  section: string;
  avatar: string;
}
export interface StaffAttendance {
  id: string;
  restaurantId: string;
  staffId: string;
  date: string;
  checkIn: string | null;
  checkOut: string | null;
  status: 'Present' | 'Absent' | 'Leave';
  markedBy: string | null;
  notes: string | null;
}
export interface AIInsight {
  id: string;
  title: string;
  description: string;
  impact: string;
  category: 'efficiency' | 'revenue' | 'inventory' | 'staffing';
}
export type PortalType = 'staff' | 'guest' | null
export interface VideoTileData {
  id: string;
  title: string;
  category: 'cooking' | 'preparation' | 'plating' | 'dining' | 'grill';
  localSrc: string;
  remoteSrc: string;
  poster: string;
  alt: string;
}
