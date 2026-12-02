import React, { useEffect, useMemo, useState } from "react";
import {
  collection,
  doc,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
} from "firebase/firestore";
import { db } from "./firebase";
import { notifyCustomer, notifyUsersBatch } from "./notifications";
import {
  Bell,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Droplets,
  ExternalLink,
  Mail,
  MapPin,
  Megaphone,
  MessageSquare,
  Package,
  Pencil,
  Phone,
  Search,
  Send,
  ShoppingBag,
  Star,
  UserCheck,
  Users,
  Wrench,
  X,
  XCircle,
} from "lucide-react";

const ORDER_STATUSES = ["Placed", "Confirmed", "Shipped", "Delivered", "Cancelled"];
const PAYMENT_STATUSES = ["Paid", "Pending", "Refunded"];
const SERVICE_STATUSES = ["Open", "Assigned", "Completed"];
const PRODUCT_CATEGORIES = ["All", "Purifiers", "Dispensers", "Pumps", "Filters", "Spares"];

const STATUS_BADGES = {
  Placed: "bg-[#EFF3F7] text-[#0F2942] border-[#CBD5E1]",
  Confirmed: "bg-[#ECFEFF] text-[#0E7490] border-[#A5F3FC]",
  Shipped: "bg-[#E0F2FE] text-[#0369A1] border-[#BAE6FD]",
  Delivered: "bg-[#ECFDF5] text-[#0F766E] border-[#A7F3D0]",
  Cancelled: "bg-[#FEF2F2] text-[#DC2626] border-[#FECACA]",
  Open: "bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]",
  Assigned: "bg-[#E0F2FE] text-[#0369A1] border-[#BAE6FD]",
  Completed: "bg-[#ECFDF5] text-[#0F766E] border-[#A7F3D0]",
  pending: "bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]",
  approved: "bg-[#ECFDF5] text-[#0F766E] border-[#A7F3D0]",
  rejected: "bg-[#FEF2F2] text-[#DC2626] border-[#FECACA]",
};

function formatCurrency(amount) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(Number(amount) || 0);
}

function formatDate(ts) {
  if (!ts) return "Just now";
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  if (Number.isNaN(d.getTime())) return "Just now";
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function buildMapUrl(lat, lng) {
  const nLat = Number(lat);
  const nLng = Number(lng);
  if (!nLat || !nLng) return null;
  return `https://www.openstreetmap.org/?mlat=${nLat}&mlon=${nLng}#map=16/${nLat}/${nLng}`;
}

function orderStepIndex(status) {
  switch ((status || "").toLowerCase()) {
    case "confirmed":
      return 1;
    case "shipped":
      return 2;
    case "delivered":
      return 3;
    default:
      return 0;
  }
}

function serviceStepIndex(status) {
  switch ((status || "").toLowerCase()) {
    case "assigned":
      return 1;
    case "completed":
      return 2;
    default:
      return 0;
  }
}

export default function App() {
  const [tab, setTab] = useState("orders");
  const [orders, setOrders] = useState([]);
  const [users, setUsers] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [products, setProducts] = useState([]);
  const [updatingId, setUpdatingId] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [pushModal, setPushModal] = useState(null);
  const [editProduct, setEditProduct] = useState(null);

  // Filters
  const [orderSearch, setOrderSearch] = useState("");
  const [orderStatusFilter, setOrderStatusFilter] = useState("All");
  const [orderRoleFilter, setOrderRoleFilter] = useState("All");

  const [dealerFilter, setDealerFilter] = useState("All");

  const [serviceSearch, setServiceSearch] = useState("");
  const [serviceFilter, setServiceFilter] = useState("All");

  const [productSearch, setProductSearch] = useState("");
  const [productCategory, setProductCategory] = useState("All");

  function pushToast({ title, detail, variant = "success" }) {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, title, detail, variant }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }

  function dismissToast(id) {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }

  useEffect(() => {
    const unsubOrders = onSnapshot(
      query(collection(db, "orders"), orderBy("createdAt", "desc")),
      (snap) => setOrders(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      (err) => console.error("Orders listener error:", err)
    );

    const unsubUsers = onSnapshot(
      collection(db, "users"),
      (snap) => setUsers(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      (err) => console.error("Users listener error:", err)
    );

    const unsubBookings = onSnapshot(
      query(collection(db, "service_bookings"), orderBy("createdAt", "desc")),
      (snap) => setBookings(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      (err) => console.error("Bookings listener error:", err)
    );

    const unsubProducts = onSnapshot(
      collection(db, "products"),
      (snap) => setProducts(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      (err) => console.error("Products listener error:", err)
    );

    return () => {
      unsubOrders();
      unsubUsers();
      unsubBookings();
      unsubProducts();
    };
  }, []);

  const usersById = useMemo(() => {
    const map = {};
    users.forEach((u) => {
      map[u.id] = u;
      if (u.uid) map[u.uid] = u;
    });
    return map;
  }, [users]);

  const dealers = useMemo(() => {
    const rank = { pending: 0, approved: 1, rejected: 2 };
    return users
      .filter((u) => (u.role || "").toLowerCase() === "dealer")
      .sort((a, b) => {
        const ra = rank[(a.dealerStatus || "pending").toLowerCase()] ?? 3;
        const rb = rank[(b.dealerStatus || "pending").toLowerCase()] ?? 3;
        return ra - rb;
      });
  }, [users]);

  function resolveCustomer(record) {
    const linked = record.userId ? usersById[record.userId] : null;
    return {
      userId: record.userId || linked?.uid || linked?.id || "",
      fcmToken: linked?.fcmToken || record.fcmToken || "",
      name: record.userName || linked?.name || "Customer",
      email: record.userEmail || record.email || linked?.email || "",
      phone: record.userPhone || record.phone || linked?.phone || "",
    };
  }

  function formatDispatchSummary(notifyRes) {
    const parts = [];
    if (notifyRes.fcmSent) parts.push("FCM Push sent");
    else if (notifyRes.pushQueued) parts.push("App Push queued");
    else if (!notifyRes.pushSkipped) parts.push("Push failed");

    if (notifyRes.emailSent) parts.push("Email sent");
    else if (!notifyRes.emailSkipped) parts.push("Email failed");

    if (notifyRes.smsSent) parts.push("SMS sent");
    else if (!notifyRes.smsSkipped) parts.push("SMS failed");

    return parts.length > 0 ? parts.join(" · ") : "No customer contact/token found";
  }

  async function updateOrderStatus(order, newStatus) {
    setUpdatingId(order.id);
    try {
      await updateDoc(doc(db, "orders", order.id), { orderStatus: newStatus });
      const contact = resolveCustomer(order);
      const displayOrderId = order.orderId || order.id.slice(0, 8);
      const notifyRes = await notifyCustomer({
        userId: contact.userId,
        fcmToken: contact.fcmToken,
        pushTitle: `Order ${displayOrderId} ${newStatus}`,
        pushBody: `Your AquaPure order (${displayOrderId}) status is now ${newStatus}.`,
        pushType: "order_status",
        routeTab: 2,
        email: contact.email,
        phone: contact.phone,
        name: contact.name,
        subjectRef: displayOrderId,
        amount: order.totalAmount || 0,
        statusLabel: `Order Status: ${newStatus}`,
        details: order.deliveryAddress || "AquaPure Store Delivery",
        smsText: `AquaPure Store: Your order #${displayOrderId} is now ${newStatus}.`,
      });
      pushToast({
        title: `Order #${displayOrderId} → ${newStatus}`,
        detail: `Firestore updated · ${formatDispatchSummary(notifyRes)}`,
      });
    } catch (err) {
      pushToast({
        title: "Failed to update order",
        detail: err?.message || "Check Firestore permissions",
        variant: "error",
      });
    } finally {
      setUpdatingId(null);
    }
  }

  async function updateOrderPaymentStatus(order, newPaymentStatus) {
    setUpdatingId(order.id);
    try {
      await updateDoc(doc(db, "orders", order.id), { paymentStatus: newPaymentStatus });
      const contact = resolveCustomer(order);
      const displayOrderId = order.orderId || order.id.slice(0, 8);
      const notifyRes = await notifyCustomer({
        userId: contact.userId,
        fcmToken: contact.fcmToken,
        pushTitle: `Payment ${newPaymentStatus} (${displayOrderId})`,
        pushBody: `Payment status for your order ${displayOrderId} has been updated to ${newPaymentStatus}.`,
        pushType: "payment_status",
        routeTab: 2,
        email: contact.email,
        phone: contact.phone,
        name: contact.name,
        subjectRef: displayOrderId,
        amount: order.totalAmount || 0,
        statusLabel: `Payment Status: ${newPaymentStatus}`,
        details: order.deliveryAddress || "AquaPure Store Delivery",
        smsText: `AquaPure Store: Payment status for order #${displayOrderId} is now ${newPaymentStatus}.`,
      });
      pushToast({
        title: `Payment #${displayOrderId} → ${newPaymentStatus}`,
        detail: `Firestore updated · ${formatDispatchSummary(notifyRes)}`,
      });
    } catch (err) {
      pushToast({
        title: "Failed to update payment status",
        detail: err?.message || "Check Firestore permissions",
        variant: "error",
      });
    } finally {
      setUpdatingId(null);
    }
  }

  async function updateDealerStatus(dealer, newStatus) {
    setUpdatingId(dealer.id);
    try {
      await updateDoc(doc(db, "users", dealer.id), { dealerStatus: newStatus });
      const business = dealer.businessName || dealer.name || "Your business";
      const isApproved = newStatus === "approved";
      const notifyRes = await notifyCustomer({
        userId: dealer.uid || dealer.id,
        fcmToken: dealer.fcmToken || "",
        pushTitle: isApproved ? "Dealer Account Approved!" : `Dealer Application ${newStatus}`,
        pushBody: isApproved
          ? `Welcome ${business}! Wholesale dealer pricing is now unlocked in the Shop.`
          : `Your dealer account status for ${business} is now ${newStatus}.`,
        pushType: "dealer_status",
        routeTab: isApproved ? 0 : 4,
        email: dealer.email || "",
        phone: dealer.phone || "",
        name: dealer.name || business,
        subjectRef: `DEALER-${dealer.id.slice(0, 6).toUpperCase()}`,
        amount: "Wholesale Tier",
        statusLabel: `Dealer Status: ${newStatus.toUpperCase()}`,
        details: dealer.address || business,
        smsText: `AquaPure Store: Your Dealer account for ${business} has been ${newStatus}.`,
      });
      pushToast({
        title: `${business} → ${newStatus}`,
        detail: `Firestore updated · ${formatDispatchSummary(notifyRes)}`,
      });
    } catch (err) {
      pushToast({
        title: "Failed to update dealer",
        detail: err?.message || "Check Firestore permissions",
        variant: "error",
      });
    } finally {
      setUpdatingId(null);
    }
  }

  async function updateBookingStatus(booking, newStatus) {
    setUpdatingId(booking.id);
    try {
      await updateDoc(doc(db, "service_bookings", booking.id), { status: newStatus });
      const contact = resolveCustomer(booking);
      const refId = booking.bookingId || booking.id.slice(0, 8);
      const serviceType = booking.serviceType || "Service";
      const notifyRes = await notifyCustomer({
        userId: contact.userId,
        fcmToken: contact.fcmToken,
        pushTitle: `Service ${refId} ${newStatus}`,
        pushBody:
          newStatus === "Assigned"
            ? `A technician has been assigned for your ${serviceType} (${booking.preferredDate || ""}).`
            : `Your ${serviceType} request (${refId}) is now ${newStatus}.`,
        pushType: "service_status",
        routeTab: 3,
        email: contact.email,
        phone: contact.phone,
        name: contact.name,
        subjectRef: refId,
        amount: `${serviceType} (${booking.purifierModel || "Purifier"})`,
        statusLabel: `Service Status: ${newStatus}`,
        details: `${booking.preferredDate || ""} ${booking.timeSlot || ""} · ${booking.address || ""}`.trim(),
        smsText: `AquaPure Service: Your ${serviceType} request (${refId}) is now ${newStatus}.`,
      });
      pushToast({
        title: `Service ${refId} → ${newStatus}`,
        detail: `Firestore updated · ${formatDispatchSummary(notifyRes)}`,
      });
    } catch (err) {
      pushToast({
        title: "Failed to update booking",
        detail: err?.message || "Check Firestore permissions",
        variant: "error",
      });
    } finally {
      setUpdatingId(null);
    }
  }

  async function handleSendCustomPush({
    mode,
    audience,
    targetUser,
    title,
    body,
    routeTab,
    alsoSendEmailSms,
    refId,
  }) {
    try {
      if (mode === "single" && targetUser?.userId) {
        const notifyRes = await notifyCustomer({
          userId: targetUser.userId,
          fcmToken: targetUser.fcmToken,
          pushTitle: title,
          pushBody: body,
          pushType: "admin_direct",
          routeTab,
          email: alsoSendEmailSms ? targetUser.email : "",
          phone: alsoSendEmailSms ? targetUser.phone : "",
          name: targetUser.name,
          subjectRef: refId || "ADMIN-MSG",
          amount: "Direct Update",
          statusLabel: title,
          details: body,
          smsText: alsoSendEmailSms ? `AquaPure: ${title} - ${body}` : "",
        });
        pushToast({
          title: `Push sent to ${targetUser.name}`,
          detail: formatDispatchSummary(notifyRes),
        });
      } else {
        const recipients = users.filter((u) => {
          const role = (u.role || "customer").toLowerCase();
          if (audience === "customers") return role !== "dealer";
          if (audience === "dealers") return role === "dealer";
          if (audience === "approved_dealers") {
            return role === "dealer" && (u.dealerStatus || "").toLowerCase() === "approved";
          }
          return true;
        });
        const res = await notifyUsersBatch({
          users: recipients,
          title,
          body,
          type: "admin_broadcast",
          refId: refId || "BROADCAST",
          routeTab,
        });
        pushToast({
          title: `Push dispatched to ${res.totalTargets} user(s)`,
          detail: `${res.queuedCount} App Push queued · ${res.fcmCount} FCM Push sent`,
        });
      }
      setPushModal(null);
    } catch (err) {
      pushToast({
        title: "Failed to send push",
        detail: err?.message || "Check Firestore permissions",
        variant: "error",
      });
    }
  }

  async function handleSaveProductUpdate({
    product,
    retailPrice,
    wholesalePrice,
    stock,
    isActive,
    notifyAudience,
  }) {
    setUpdatingId(product.id);
    try {
      await updateDoc(doc(db, "products", product.id), {
        retailPrice: Number(retailPrice) || 0,
        wholesalePrice: Number(wholesalePrice) || 0,
        stock: Math.max(0, Number(stock) || 0),
        isActive: Boolean(isActive),
      });

      let pushInfo = "No push broadcast selected";
      if (notifyAudience && notifyAudience !== "none") {
        const recipients = users.filter((u) => {
          const role = (u.role || "customer").toLowerCase();
          if (notifyAudience === "customers") return role !== "dealer";
          if (notifyAudience === "approved_dealers") {
            return role === "dealer" && (u.dealerStatus || "").toLowerCase() === "approved";
          }
          return true;
        });
        const title = !isActive
          ? `${product.name} Currently Unavailable`
          : `Catalog Update: ${product.name}`;
        const body = !isActive
          ? `${product.name} is temporarily out of stock in the AquaPure Shop.`
          : notifyAudience === "approved_dealers"
          ? `Dealer wholesale price updated to ${formatCurrency(wholesalePrice)} (Stock: ${stock}).`
          : `Now available at ${formatCurrency(retailPrice)} (${stock} units in stock).`;

        const res = await notifyUsersBatch({
          users: recipients,
          title,
          body,
          type: "catalog_update",
          refId: product.id,
          routeTab: 0,
        });
        pushInfo = `${res.queuedCount} App Push · ${res.fcmCount} FCM sent`;
      }

      pushToast({
        title: `Updated ${product.name}`,
        detail: `Firestore catalog saved · ${pushInfo}`,
      });
      setEditProduct(null);
    } catch (err) {
      pushToast({
        title: "Failed to update product",
        detail: err?.message || "Check Firestore permissions",
        variant: "error",
      });
    } finally {
      setUpdatingId(null);
    }
  }

  const totalRevenue = useMemo(
    () =>
      orders
        .filter((o) => o.orderStatus !== "Cancelled")
        .reduce((sum, o) => sum + (Number(o.totalAmount) || 0), 0),
    [orders]
  );

  const pendingDealersCount = useMemo(
    () => dealers.filter((d) => (d.dealerStatus || "pending") === "pending").length,
    [dealers]
  );

  const openBookingsCount = useMemo(
    () => bookings.filter((b) => (b.status || "Open") === "Open").length,
    [bookings]
  );

  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return orders.filter((o) => {
      const statusOk = orderStatusFilter === "All" || (o.orderStatus || "Placed") === orderStatusFilter;
      const role = (o.userRole || "customer").toLowerCase();
      const roleOk =
        orderRoleFilter === "All" ||
        (orderRoleFilter === "Customer" && role !== "dealer") ||
        (orderRoleFilter === "Dealer" && role === "dealer");
      if (!statusOk || !roleOk) return false;
      if (!q) return true;
      const contact = resolveCustomer(o);
      return [o.orderId, o.id, contact.name, contact.phone, contact.email, o.paymentId]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [orders, orderSearch, orderStatusFilter, orderRoleFilter, usersById]);

  const filteredDealers = useMemo(() => {
    if (dealerFilter === "All") return dealers;
    return dealers.filter((d) => (d.dealerStatus || "pending").toLowerCase() === dealerFilter.toLowerCase());
  }, [dealers, dealerFilter]);

  const filteredBookings = useMemo(() => {
    const q = serviceSearch.trim().toLowerCase();
    return bookings.filter((b) => {
      const statusOk = serviceFilter === "All" || (b.status || "Open") === serviceFilter;
      if (!statusOk) return false;
      if (!q) return true;
      const contact = resolveCustomer(b);
      return [
        b.bookingId,
        b.id,
        b.serviceType,
        b.purifierModel,
        b.address,
        contact.name,
        contact.phone,
        contact.email,
      ]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [bookings, serviceSearch, serviceFilter, usersById]);

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    return products.filter((p) => {
      const catOk = productCategory === "All" || (p.category || "").toLowerCase() === productCategory.toLowerCase();
      if (!catOk) return false;
      if (!q) return true;
      return [p.name, p.brand, p.category, p.id]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [products, productSearch, productCategory]);

  return (
    <div className="min-h-screen bg-[#F6F8FA] text-[#0F172A]">
      {/* Top Sticky Nordic Mineral Header */}
      <header className="sticky top-0 z-30 border-b border-[#E5EAF0] bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0F2942] text-white shadow-sm">
              <Droplets className="h-5 w-5 text-[#ECFEFF]" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-extrabold tracking-tight text-[#0F2942]">AquaPure Admin</h1>
                <span className="hidden rounded-md bg-[#ECFEFF] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#0E7490] sm:inline-block">
                  Enterprise Desk
                </span>
              </div>
              <p className="text-xs text-[#64748B]">water-purifier-da686 · Orders, Dealers & Service</p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              onClick={() =>
                setPushModal({
                  mode: "broadcast",
                  audience: "all",
                  title: "AquaPure Store Update",
                  body: "",
                  routeTab: 0,
                  alsoSendEmailSms: false,
                  refId: "BROADCAST",
                })
              }
              className="inline-flex items-center gap-1.5 rounded-full bg-[#0F2942] px-3.5 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#164E63]"
            >
              <Megaphone className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Broadcast Push</span>
              <span className="sm:hidden">Push</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {/* Top 4 Clickable KPI Stat Cards */}
        <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
          <StatCard
            icon={<ShoppingBag className="h-5 w-5" />}
            label="Total Orders"
            value={orders.length}
            sub={`Revenue ${formatCurrency(totalRevenue)}`}
            active={tab === "orders"}
            onClick={() => setTab("orders")}
          />
          <StatCard
            icon={<Users className="h-5 w-5" />}
            label="Pending Dealers"
            value={pendingDealersCount}
            sub={`${dealers.length} total dealers`}
            active={tab === "dealers"}
            onClick={() => setTab("dealers")}
          />
          <StatCard
            icon={<Wrench className="h-5 w-5" />}
            label="Open Services"
            value={openBookingsCount}
            sub={`${bookings.length} total requests`}
            active={tab === "service"}
            onClick={() => setTab("service")}
          />
          <StatCard
            icon={<Package className="h-5 w-5" />}
            label="Catalog Products"
            value={products.length}
            sub="Retail & B2B SKUs"
            active={tab === "products"}
            onClick={() => setTab("products")}
          />
        </div>

        {/* Navigation Tab Bar */}
        <div className="mb-6 flex flex-wrap items-center gap-2 border-b border-[#E5EAF0] pb-3.5">
          <TabButton
            active={tab === "orders"}
            onClick={() => setTab("orders")}
            icon={<ShoppingBag className="h-4 w-4" />}
            label={`Orders (${orders.length})`}
          />
          <TabButton
            active={tab === "dealers"}
            onClick={() => setTab("dealers")}
            icon={<Users className="h-4 w-4" />}
            label={`Dealers (${dealers.length})`}
            badge={pendingDealersCount}
          />
          <TabButton
            active={tab === "service"}
            onClick={() => setTab("service")}
            icon={<Wrench className="h-4 w-4" />}
            label={`Service Desk (${bookings.length})`}
            badge={openBookingsCount}
          />
          <TabButton
            active={tab === "products"}
            onClick={() => setTab("products")}
            icon={<Package className="h-4 w-4" />}
            label={`Catalog (${products.length})`}
          />
        </div>

        {/* ORDERS TAB */}
        {tab === "orders" && (
          <section key="orders-tab" className="animate-fade-slide space-y-4">
            <div className="rounded-2xl border border-[#E5EAF0] bg-white p-4 shadow-sm">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <SearchInput
                  value={orderSearch}
                  onChange={setOrderSearch}
                  placeholder="Search Order ID, Customer Name, Phone, Email, or Razorpay ID..."
                />
                <div className="flex flex-wrap items-center gap-1.5">
                  {["All", "Customer", "Dealer"].map((role) => (
                    <FilterPill
                      key={role}
                      active={orderRoleFilter === role}
                      onClick={() => setOrderRoleFilter(role)}
                      label={role === "All" ? "All Roles" : role}
                    />
                  ))}
                </div>
              </div>

              <div className="mt-3 flex flex-wrap gap-1.5 border-t border-[#EFF3F7] pt-3">
                {["All", ...ORDER_STATUSES].map((status) => (
                  <FilterPill
                    key={status}
                    active={orderStatusFilter === status}
                    onClick={() => setOrderStatusFilter(status)}
                    label={status}
                  />
                ))}
              </div>
            </div>

            {filteredOrders.length === 0 ? (
              <EmptyState text="No matching orders found. Adjust filters or place an order from the Android app." />
            ) : (
              <div className="space-y-3.5">
                {filteredOrders.map((order) => {
                  const contact = resolveCustomer(order);
                  const mapUrl = buildMapUrl(order.lat, order.lng);
                  const isDealerOrder = (order.userRole || "").toLowerCase() === "dealer";
                  const status = order.orderStatus || "Placed";
                  const displayOrderId = order.orderId || order.id.slice(0, 8);

                  return (
                    <article
                      key={order.id}
                      className="rounded-2xl border border-[#E5EAF0] bg-white p-5 shadow-sm transition-all duration-200 hover:border-[#CBD5E1] hover:shadow-md"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div className="min-w-0 flex-1 space-y-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-sm font-extrabold text-[#0F2942]">
                              #{displayOrderId}
                            </span>
                            <span
                              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                                isDealerOrder
                                  ? "border-[#BAE6FD] bg-[#E0F2FE] text-[#0F2942]"
                                  : "border-[#E5EAF0] bg-[#EFF3F7] text-[#334155]"
                              }`}
                            >
                              {isDealerOrder ? "Dealer Bulk" : "Customer"}
                            </span>
                            <span
                              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                                STATUS_BADGES[status] || "border-[#E5EAF0] bg-[#EFF3F7] text-[#334155]"
                              }`}
                            >
                              {status}
                            </span>
                            {order.paymentId && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-[#A7F3D0] bg-[#ECFDF5] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#0F766E]">
                                <Check className="h-3 w-3" /> {order.paymentId}
                              </span>
                            )}
                            {Number(order.walletCreditUsed) > 0 && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-[#FDE68A] bg-[#FEF3C7] px-2.5 py-0.5 text-[10px] font-bold text-[#B45309]">
                                Wallet -{formatCurrency(order.walletCreditUsed)}
                              </span>
                            )}
                            {contact.fcmToken && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-[#A5F3FC] bg-[#ECFEFF] px-2 py-0.5 text-[10px] font-bold text-[#0E7490]">
                                <Bell className="h-3 w-3" /> Push Ready
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#475569]">
                            <span className="font-semibold text-[#0F172A]">{contact.name}</span>
                            {contact.phone && (
                              <span className="inline-flex items-center gap-1">
                                <Phone className="h-3.5 w-3.5 text-[#0E7490]" />
                                {contact.phone}
                              </span>
                            )}
                            {contact.email && (
                              <span className="inline-flex items-center gap-1">
                                <Mail className="h-3.5 w-3.5 text-[#0E7490]" />
                                {contact.email}
                              </span>
                            )}
                            <span className="inline-flex items-center gap-1">
                              <Clock className="h-3.5 w-3.5 text-[#64748B]" />
                              {formatDate(order.createdAt)}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
                            <MapPin className="h-3.5 w-3.5 shrink-0 text-[#0E7490]" />
                            <span>{order.deliveryAddress || "No delivery address provided"}</span>
                            {mapUrl && (
                              <a
                                href={mapUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 font-semibold text-[#0E7490] hover:underline"
                              >
                                View on Map <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5">
                          <div className="mr-1 text-right">
                            <p className="text-lg font-extrabold text-[#0F172A]">{formatCurrency(order.totalAmount)}</p>
                            <p className="text-xs text-[#64748B]">{order.items?.length || 0} item(s)</p>
                          </div>

                          <select
                            disabled={updatingId === order.id}
                            value={order.paymentStatus || "Paid"}
                            onChange={(e) => updateOrderPaymentStatus(order, e.target.value)}
                            title="Update Payment Status"
                            className="rounded-xl border border-[#E5EAF0] bg-[#F6F8FA] px-2.5 py-2 text-xs font-semibold text-[#0E7490] transition focus:border-[#0E7490] focus:bg-white focus:outline-none disabled:opacity-50"
                          >
                            {PAYMENT_STATUSES.map((ps) => (
                              <option key={ps} value={ps}>
                                Pay: {ps}
                              </option>
                            ))}
                          </select>

                          <select
                            disabled={updatingId === order.id}
                            value={status}
                            onChange={(e) => updateOrderStatus(order, e.target.value)}
                            className="rounded-xl border border-[#E5EAF0] bg-[#F6F8FA] px-3 py-2 text-xs font-bold text-[#0F2942] transition focus:border-[#0E7490] focus:bg-white focus:outline-none disabled:opacity-50"
                          >
                            {ORDER_STATUSES.map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>

                          {contact.userId && (
                            <button
                              onClick={() =>
                                setPushModal({
                                  mode: "single",
                                  targetUser: contact,
                                  title: `Update on Order #${displayOrderId}`,
                                  body: "",
                                  routeTab: 2,
                                  alsoSendEmailSms: false,
                                  refId: displayOrderId,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-xl border border-[#A5F3FC] bg-[#ECFEFF] px-2.5 py-2 text-xs font-bold text-[#0E7490] transition hover:bg-[#CFFAFE]"
                              title="Send custom push notification to customer/dealer"
                            >
                              <Send className="h-3.5 w-3.5" />
                              Push
                            </button>
                          )}
                        </div>
                      </div>

                      {/* 4-Step Progress Tracker */}
                      <div className="mt-4 border-t border-[#EFF3F7] pt-3.5">
                        {status === "Cancelled" ? (
                          <div className="flex items-center gap-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs font-semibold text-[#DC2626]">
                            <XCircle className="h-4 w-4" />
                            Order Cancelled
                          </div>
                        ) : (
                          <ProgressTracker
                            steps={["Placed", "Confirmed", "Shipped", "Delivered"]}
                            activeIndex={orderStepIndex(status)}
                          />
                        )}
                      </div>

                      {/* Line Items with Thumbnails */}
                      {order.items && order.items.length > 0 && (
                        <div className="mt-3.5 grid gap-2 border-t border-[#EFF3F7] pt-3.5 sm:grid-cols-2 lg:grid-cols-3">
                          {order.items.map((item, idx) => (
                            <div
                              key={idx}
                              className="flex items-center gap-2.5 rounded-xl border border-[#E5EAF0] bg-[#F6F8FA] p-2"
                            >
                              <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#E5EAF0] bg-white p-1">
                                {item.imageUrl ? (
                                  <img
                                    src={item.imageUrl}
                                    alt={item.name}
                                    className="max-h-full max-w-full object-contain"
                                  />
                                ) : (
                                  <Droplets className="h-4 w-4 text-[#0E7490]" />
                                )}
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-xs font-bold text-[#0F172A]">{item.name}</p>
                                <p className="text-[11px] text-[#64748B]">
                                  Qty {item.qty} × {formatCurrency(item.unitPrice)}
                                </p>
                              </div>
                              <span className="text-xs font-extrabold text-[#0F2942]">
                                {formatCurrency((item.unitPrice || 0) * (item.qty || 1))}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* DEALERS TAB */}
        {tab === "dealers" && (
          <section key="dealers-tab" className="animate-fade-slide space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E5EAF0] bg-white p-4 shadow-sm">
              <div className="flex flex-wrap gap-1.5">
                {["All", "Pending", "Approved", "Rejected"].map((f) => (
                  <FilterPill
                    key={f}
                    active={dealerFilter === f}
                    onClick={() => setDealerFilter(f)}
                    label={f}
                  />
                ))}
              </div>
              <p className="text-xs text-[#64748B]">
                Approving unlocks Dealer Wholesale pricing immediately in the Android app.
              </p>
            </div>

            {filteredDealers.length === 0 ? (
              <EmptyState text="No dealer accounts match this filter." />
            ) : (
              <div className="space-y-3">
                {filteredDealers.map((dealer) => {
                  const status = dealer.dealerStatus || "pending";
                  return (
                    <article
                      key={dealer.id}
                      className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#E5EAF0] bg-white p-5 shadow-sm transition-all duration-200 hover:border-[#CBD5E1] hover:shadow-md"
                    >
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#ECFEFF] text-[#0E7490]">
                            <Building2 className="h-4 w-4" />
                          </div>
                          <h3 className="text-sm font-extrabold text-[#0F2942]">
                            {dealer.businessName || dealer.name || "Unnamed Dealer"}
                          </h3>
                          <span
                            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold capitalize ${
                              STATUS_BADGES[status] || "border-[#E5EAF0] bg-[#EFF3F7] text-[#334155]"
                            }`}
                          >
                            {status}
                          </span>
                          {dealer.fcmToken && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-[#A5F3FC] bg-[#ECFEFF] px-2 py-0.5 text-[10px] font-bold text-[#0E7490]">
                              <Bell className="h-3 w-3" /> Push Ready
                            </span>
                          )}
                          {(dealer.referralCode || Number(dealer.referralCredits) > 0) && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-[#E5EAF0] bg-[#F6F8FA] px-2 py-0.5 font-mono text-[10px] font-bold text-[#0F2942]">
                              {dealer.referralCode || "REF"} · ₹{Number(dealer.referralCredits) || 0}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#475569]">
                          <span className="inline-flex items-center gap-1 font-semibold text-[#0F172A]">
                            <UserCheck className="h-3.5 w-3.5 text-[#0E7490]" />
                            {dealer.name || "Owner"}
                          </span>
                          {dealer.email && (
                            <span className="inline-flex items-center gap-1">
                              <Mail className="h-3.5 w-3.5 text-[#0E7490]" />
                              {dealer.email}
                            </span>
                          )}
                          {dealer.phone && (
                            <span className="inline-flex items-center gap-1">
                              <Phone className="h-3.5 w-3.5 text-[#0E7490]" />
                              {dealer.phone}
                            </span>
                          )}
                        </div>

                        {dealer.address && (
                          <p className="inline-flex items-center gap-1 text-xs text-[#64748B]">
                            <MapPin className="h-3.5 w-3.5 text-[#0E7490]" />
                            {dealer.address}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          onClick={() =>
                            setPushModal({
                              mode: "single",
                              targetUser: {
                                userId: dealer.uid || dealer.id,
                                fcmToken: dealer.fcmToken || "",
                                name: dealer.businessName || dealer.name || "Dealer",
                                email: dealer.email || "",
                                phone: dealer.phone || "",
                              },
                              title: `Dealer Update for ${dealer.businessName || dealer.name || "Partner"}`,
                              body: "",
                              routeTab: 4,
                              alsoSendEmailSms: false,
                              refId: `DEALER-${dealer.id.slice(0, 6).toUpperCase()}`,
                            })
                          }
                          className="inline-flex items-center gap-1.5 rounded-xl border border-[#A5F3FC] bg-[#ECFEFF] px-3 py-2 text-xs font-bold text-[#0E7490] transition hover:bg-[#CFFAFE]"
                        >
                          <Send className="h-3.5 w-3.5" /> Push
                        </button>
                        <button
                          disabled={updatingId === dealer.id || status === "approved"}
                          onClick={() => updateDealerStatus(dealer, "approved")}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F766E] px-3.5 py-2 text-xs font-bold text-white transition hover:bg-[#0D9488] disabled:opacity-40"
                        >
                          <CheckCircle2 className="h-4 w-4" /> Approve
                        </button>
                        <button
                          disabled={updatingId === dealer.id || status === "rejected"}
                          onClick={() => updateDealerStatus(dealer, "rejected")}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2 text-xs font-bold text-[#DC2626] transition hover:bg-[#FEE2E2] disabled:opacity-40"
                        >
                          <XCircle className="h-4 w-4" /> Reject
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* SERVICE DESK TAB */}
        {tab === "service" && (
          <section key="service-tab" className="animate-fade-slide space-y-4">
            <div className="rounded-2xl border border-[#E5EAF0] bg-white p-4 shadow-sm">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <SearchInput
                  value={serviceSearch}
                  onChange={setServiceSearch}
                  placeholder="Search Booking ID, Purifier Model, Customer, or Address..."
                />
                <div className="flex flex-wrap gap-1.5">
                  {["All", ...SERVICE_STATUSES].map((s) => (
                    <FilterPill
                      key={s}
                      active={serviceFilter === s}
                      onClick={() => setServiceFilter(s)}
                      label={s}
                    />
                  ))}
                </div>
              </div>
            </div>

            {filteredBookings.length === 0 ? (
              <EmptyState text="No service requests match this filter." />
            ) : (
              <div className="space-y-3.5">
                {filteredBookings.map((b) => {
                  const contact = resolveCustomer(b);
                  const mapUrl = buildMapUrl(b.lat, b.lng);
                  const status = b.status || "Open";
                  const refId = b.bookingId || b.id.slice(0, 8);

                  return (
                    <article
                      key={b.id}
                      className="rounded-2xl border border-[#E5EAF0] bg-white p-5 shadow-sm transition-all duration-200 hover:border-[#CBD5E1] hover:shadow-md"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div className="min-w-0 flex-1 space-y-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-sm font-extrabold text-[#0F2942]">{refId}</span>
                            <span className="rounded-full border border-[#A5F3FC] bg-[#ECFEFF] px-2.5 py-0.5 text-[11px] font-bold text-[#0E7490]">
                              {b.serviceType || "Service"}
                            </span>
                            <span
                              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                                STATUS_BADGES[status] || "border-[#E5EAF0] bg-[#EFF3F7] text-[#334155]"
                              }`}
                            >
                              {status}
                            </span>
                            {contact.fcmToken && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-[#A5F3FC] bg-[#ECFEFF] px-2 py-0.5 text-[10px] font-bold text-[#0E7490]">
                                <Bell className="h-3 w-3" /> Push Ready
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#475569]">
                            <span className="font-semibold text-[#0F172A]">{contact.name}</span>
                            {contact.phone && (
                              <span className="inline-flex items-center gap-1">
                                <Phone className="h-3.5 w-3.5 text-[#0E7490]" />
                                {contact.phone}
                              </span>
                            )}
                            {contact.email && (
                              <span className="inline-flex items-center gap-1">
                                <Mail className="h-3.5 w-3.5 text-[#0E7490]" />
                                {contact.email}
                              </span>
                            )}
                            <span className="inline-flex items-center gap-1 font-medium text-[#0F2942]">
                              <Droplets className="h-3.5 w-3.5 text-[#0E7490]" />
                              {b.purifierModel || "Model N/A"}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#64748B]">
                            <span className="inline-flex items-center gap-1">
                              <Calendar className="h-3.5 w-3.5 text-[#0E7490]" />
                              {b.preferredDate || "Flexible date"}
                              {b.timeSlot ? ` · ${b.timeSlot}` : ""}
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="h-3.5 w-3.5 text-[#0E7490]" />
                              {b.address || "No address provided"}
                            </span>
                            {mapUrl && (
                              <a
                                href={mapUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 font-semibold text-[#0E7490] hover:underline"
                              >
                                View on Map <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </div>

                          {b.issueReason && (
                            <div className="inline-flex items-start gap-1.5 rounded-xl border border-[#E5EAF0] bg-[#F6F8FA] px-3 py-1.5 text-xs text-[#334155]">
                              <MessageSquare className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0E7490]" />
                              <span>{b.issueReason}</span>
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <select
                            disabled={updatingId === b.id}
                            value={status}
                            onChange={(e) => updateBookingStatus(b, e.target.value)}
                            className="rounded-xl border border-[#E5EAF0] bg-[#F6F8FA] px-3 py-2 text-xs font-bold text-[#0F2942] transition focus:border-[#0E7490] focus:bg-white focus:outline-none disabled:opacity-50"
                          >
                            {SERVICE_STATUSES.map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                          {contact.userId && (
                            <button
                              onClick={() =>
                                setPushModal({
                                  mode: "single",
                                  targetUser: contact,
                                  title: `Technician Update (${refId})`,
                                  body: "",
                                  routeTab: 3,
                                  alsoSendEmailSms: false,
                                  refId,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-xl border border-[#A5F3FC] bg-[#ECFEFF] px-2.5 py-2 text-xs font-bold text-[#0E7490] transition hover:bg-[#CFFAFE]"
                              title="Send custom push alert for this service request"
                            >
                              <Send className="h-3.5 w-3.5" />
                              Push
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="mt-4 border-t border-[#EFF3F7] pt-3.5">
                        <ProgressTracker
                          steps={["Open", "Assigned", "Completed"]}
                          activeIndex={serviceStepIndex(status)}
                        />
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* CATALOG TAB */}
        {tab === "products" && (
          <section key="products-tab" className="animate-fade-slide space-y-4">
            <div className="rounded-2xl border border-[#E5EAF0] bg-white p-4 shadow-sm">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <SearchInput
                  value={productSearch}
                  onChange={setProductSearch}
                  placeholder="Search product name, brand, category or SKU..."
                />
                <div className="flex flex-wrap gap-1.5">
                  {PRODUCT_CATEGORIES.map((cat) => (
                    <FilterPill
                      key={cat}
                      active={productCategory === cat}
                      onClick={() => setProductCategory(cat)}
                      label={cat}
                    />
                  ))}
                </div>
              </div>
            </div>

            {filteredProducts.length === 0 ? (
              <EmptyState text="No products match your search or category filter." />
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {filteredProducts.map((p) => (
                  <article
                    key={p.id}
                    className="overflow-hidden rounded-2xl border border-[#E5EAF0] bg-white shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-[#CBD5E1] hover:shadow-md"
                  >
                    <div className="relative flex h-44 items-center justify-center border-b border-[#EFF3F7] bg-[#F6F8FA] p-4">
                      {p.imageUrl ? (
                        <img src={p.imageUrl} alt={p.name} className="max-h-full max-w-full object-contain" />
                      ) : (
                        <Droplets className="h-10 w-10 text-[#0E7490]" />
                      )}
                      <span className="absolute left-3 top-3 rounded-full border border-[#E5EAF0] bg-white px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#0E7490]">
                        {p.category}
                      </span>
                      <button
                        onClick={() => setEditProduct(p)}
                        className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full border border-[#E5EAF0] bg-white px-2.5 py-1 text-[10px] font-bold text-[#0F2942] shadow-sm transition hover:border-[#0E7490] hover:bg-[#ECFEFF] hover:text-[#0E7490]"
                      >
                        <Pencil className="h-3 w-3" /> Edit
                      </button>
                      {p.isActive === false && (
                        <span className="absolute bottom-2.5 right-3 rounded-full border border-[#FECACA] bg-[#FEF2F2] px-2 py-0.5 text-[10px] font-bold text-[#DC2626]">
                          Inactive
                        </span>
                      )}
                    </div>

                    <div className="space-y-2 p-4">
                      <h3 className="line-clamp-2 min-h-[2.5rem] text-sm font-bold text-[#0F172A]">{p.name}</h3>

                      <div className="flex items-center justify-between text-[11px] text-[#64748B]">
                        <span className="inline-flex items-center gap-1 font-semibold text-[#0F172A]">
                          <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                          {p.rating || "4.5"}
                        </span>
                        <span>Stock: {p.stock ?? 0}</span>
                        <span>MOQ: {p.minBulkQty ?? 1}</span>
                      </div>

                      <div className="flex items-baseline justify-between border-t border-[#EFF3F7] pt-2 text-xs">
                        <div>
                          <span className="block text-[10px] text-[#64748B]">Retail</span>
                          <span className="text-sm font-extrabold text-[#0F172A]">
                            {formatCurrency(p.retailPrice)}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="block text-[10px] text-[#0E7490]">Dealer Wholesale</span>
                          <span className="text-sm font-extrabold text-[#0E7490]">
                            {formatCurrency(p.wholesalePrice)}
                          </span>
                        </div>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}
      </main>

      {/* Bottom-Right Animated Toast Notification Stack */}
      <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-full max-w-sm flex-col gap-2.5 px-4 sm:px-0">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className="animate-toast-in pointer-events-auto flex items-start gap-3 rounded-2xl border border-[#E5EAF0] bg-white p-3.5 shadow-lg"
          >
            <div
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                toast.variant === "error"
                  ? "bg-[#FEF2F2] text-[#DC2626]"
                  : "bg-[#ECFEFF] text-[#0E7490]"
              }`}
            >
              {toast.variant === "error" ? (
                <XCircle className="h-4 w-4" />
              ) : (
                <Bell className="h-4 w-4" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-extrabold text-[#0F172A]">{toast.title}</p>
              <p className="mt-0.5 text-[11px] text-[#64748B]">{toast.detail}</p>
            </div>
            <button
              onClick={() => dismissToast(toast.id)}
              className="rounded-lg p-1 text-[#94A3B8] transition hover:bg-[#EFF3F7] hover:text-[#0F172A]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>

      {pushModal && (
        <SendPushModal
          initial={pushModal}
          onClose={() => setPushModal(null)}
          onSubmit={handleSendCustomPush}
        />
      )}

      {editProduct && (
        <EditProductModal
          product={editProduct}
          saving={updatingId === editProduct.id}
          onClose={() => setEditProduct(null)}
          onSubmit={handleSaveProductUpdate}
        />
      )}
    </div>
  );
}

function StatCard({ icon, label, value, sub, active, onClick }) {
  return (
    <button
      onClick={onClick}
      className={`group rounded-2xl border p-4 text-left transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md ${
        active
          ? "border-[#0F2942] bg-white shadow-sm ring-1 ring-[#0F2942]/10"
          : "border-[#E5EAF0] bg-white shadow-sm hover:border-[#CBD5E1]"
      }`}
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-[#64748B]">{label}</span>
        <span
          className={`flex h-8 w-8 items-center justify-center rounded-xl transition-colors ${
            active
              ? "bg-[#0F2942] text-white"
              : "bg-[#ECFEFF] text-[#0E7490] group-hover:bg-[#0F2942] group-hover:text-white"
          }`}
        >
          {icon}
        </span>
      </div>
      <p className="mt-2 text-2xl font-extrabold tracking-tight text-[#0F172A]">{value}</p>
      <p className="mt-0.5 text-xs font-medium text-[#64748B]">{sub}</p>
    </button>
  );
}

function TabButton({ active, onClick, icon, label, badge }) {
  return (
    <button
      onClick={onClick}
      className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold transition-all duration-150 ${
        active
          ? "bg-[#0F2942] text-white shadow-sm"
          : "border border-[#E5EAF0] bg-white text-[#475569] hover:bg-[#EFF3F7] hover:text-[#0F2942]"
      }`}
    >
      {icon}
      <span>{label}</span>
      {badge > 0 && (
        <span
          className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
            active ? "bg-[#0E7490] text-white" : "bg-[#FEF3C7] text-[#B45309]"
          }`}
        >
          {badge}
        </span>
      )}
    </button>
  );
}

function FilterPill({ active, onClick, label }) {
  return (
    <button
      onClick={onClick}
      className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
        active
          ? "bg-[#0F2942] text-white"
          : "border border-[#E5EAF0] bg-[#F6F8FA] text-[#475569] hover:bg-[#EFF3F7]"
      }`}
    >
      {label}
    </button>
  );
}

function SearchInput({ value, onChange, placeholder }) {
  return (
    <div className="relative flex-1">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#0E7490]" />
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full rounded-xl border border-[#E5EAF0] bg-[#F6F8FA] py-2 pl-9 pr-8 text-xs font-medium text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0E7490] focus:bg-white focus:outline-none"
      />
      {value && (
        <button
          onClick={() => onChange("")}
          className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-[#94A3B8] hover:text-[#0F172A]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

function ProgressTracker({ steps, activeIndex }) {
  return (
    <div className="w-full">
      <div className="flex items-center">
        {steps.map((step, idx) => {
          const done = idx <= activeIndex;
          return (
            <React.Fragment key={step}>
              <div className="flex items-center gap-1.5">
                <div
                  className={`flex h-5 w-5 items-center justify-center rounded-full transition-colors duration-300 ${
                    done ? "bg-[#0E7490] text-white" : "bg-[#E5EAF0] text-[#94A3B8]"
                  }`}
                >
                  {done ? <Check className="h-3 w-3" /> : <span className="h-1.5 w-1.5 rounded-full bg-current" />}
                </div>
                <span
                  className={`text-[11px] font-semibold ${
                    done ? "text-[#0F2942]" : "text-[#94A3B8]"
                  }`}
                >
                  {step}
                </span>
              </div>
              {idx < steps.length - 1 && (
                <div
                  className={`mx-2 h-0.5 flex-1 rounded-full transition-colors duration-300 ${
                    idx < activeIndex ? "bg-[#0E7490]" : "bg-[#E5EAF0]"
                  }`}
                />
              )}
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
}

function EmptyState({ text }) {
  return (
    <div className="rounded-2xl border border-dashed border-[#CBD5E1] bg-white p-10 text-center text-sm font-medium text-[#64748B]">
      {text}
    </div>
  );
}

function SendPushModal({ initial, onClose, onSubmit }) {
  const [audience, setAudience] = useState(initial.audience || "all");
  const [title, setTitle] = useState(initial.title || "");
  const [body, setBody] = useState(initial.body || "");
  const [routeTab, setRouteTab] = useState(typeof initial.routeTab === "number" ? initial.routeTab : 0);
  const [alsoSendEmailSms, setAlsoSendEmailSms] = useState(Boolean(initial.alsoSendEmailSms));
  const [sending, setSending] = useState(false);

  const isSingle = initial.mode === "single";

  async function submitForm(e) {
    e.preventDefault();
    if (!title.trim() || !body.trim()) return;
    setSending(true);
    try {
      await onSubmit({
        mode: initial.mode,
        audience,
        targetUser: initial.targetUser,
        title: title.trim(),
        body: body.trim(),
        routeTab,
        alsoSendEmailSms,
        refId: initial.refId,
      });
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/45 p-4 backdrop-blur-xs">
      <div className="animate-fade-slide w-full max-w-md rounded-2xl border border-[#E5EAF0] bg-white p-5 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold text-[#0F2942]">
              {isSingle ? `Push to ${initial.targetUser?.name || "User"}` : "Broadcast Push Notification"}
            </h2>
            <p className="mt-0.5 text-xs text-[#64748B]">
              {isSingle
                ? initial.targetUser?.fcmToken
                  ? "Delivers via FCM & live Firestore App Sync"
                  : "Delivers via live Firestore App Sync"
                : "Instant alert across selected AquaPure app users"}
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-[#64748B] hover:bg-[#EFF3F7] hover:text-[#0F172A]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={submitForm} className="mt-4 space-y-3.5">
          {!isSingle && (
            <div>
              <label className="mb-1 block text-xs font-bold text-[#334155]">Audience</label>
              <select
                value={audience}
                onChange={(e) => setAudience(e.target.value)}
                className="w-full rounded-xl border border-[#E5EAF0] bg-[#F6F8FA] px-3 py-2 text-xs font-semibold text-[#0F172A] focus:border-[#0E7490] focus:bg-white focus:outline-none"
              >
                <option value="all">All Users (Customers & Dealers)</option>
                <option value="customers">Customers Only</option>
                <option value="dealers">All Dealers</option>
                <option value="approved_dealers">Approved Dealers Only</option>
              </select>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-bold text-[#334155]">Notification Title</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Order Dispatched / Technician On The Way"
              className="w-full rounded-xl border border-[#E5EAF0] bg-[#F6F8FA] px-3 py-2 text-xs font-medium text-[#0F172A] focus:border-[#0E7490] focus:bg-white focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-[#334155]">Message</label>
            <textarea
              required
              rows={3}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Write a clear, helpful message for the user..."
              className="w-full rounded-xl border border-[#E5EAF0] bg-[#F6F8FA] px-3 py-2 text-xs font-medium text-[#0F172A] focus:border-[#0E7490] focus:bg-white focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-[#334155]">Open Screen on Tap</label>
            <select
              value={routeTab}
              onChange={(e) => setRouteTab(Number(e.target.value))}
              className="w-full rounded-xl border border-[#E5EAF0] bg-[#F6F8FA] px-3 py-2 text-xs font-semibold text-[#0F172A] focus:border-[#0E7490] focus:bg-white focus:outline-none"
            >
              <option value={0}>Shop Catalog</option>
              <option value={2}>Orders</option>
              <option value={3}>Service & Bookings</option>
              <option value={4}>Profile & Dealer Status</option>
            </select>
          </div>

          {isSingle && (initial.targetUser?.email || initial.targetUser?.phone) && (
            <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-[#E5EAF0] bg-[#F6F8FA] px-3 py-2 text-xs font-medium text-[#334155]">
              <input
                type="checkbox"
                checked={alsoSendEmailSms}
                onChange={(e) => setAlsoSendEmailSms(e.target.checked)}
                className="accent-[#0E7490]"
              />
              Also send EmailJS email & TextBee SMS
            </label>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[#E5EAF0] px-3.5 py-2 text-xs font-bold text-[#475569] hover:bg-[#EFF3F7]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={sending || !title.trim() || !body.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F2942] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#164E63] disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              {sending ? "Sending..." : "Send Push"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function EditProductModal({ product, saving, onClose, onSubmit }) {
  const [retailPrice, setRetailPrice] = useState(String(product.retailPrice ?? 0));
  const [wholesalePrice, setWholesalePrice] = useState(String(product.wholesalePrice ?? 0));
  const [stock, setStock] = useState(String(product.stock ?? 0));
  const [isActive, setIsActive] = useState(product.isActive !== false);
  const [notifyAudience, setNotifyAudience] = useState("none");

  function handleSubmit(e) {
    e.preventDefault();
    onSubmit({
      product,
      retailPrice,
      wholesalePrice,
      stock,
      isActive,
      notifyAudience,
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/45 p-4 backdrop-blur-xs">
      <div className="animate-fade-slide w-full max-w-md rounded-2xl border border-[#E5EAF0] bg-white p-5 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold text-[#0F2942]">Edit SKU & Notify</h2>
            <p className="mt-0.5 line-clamp-1 text-xs text-[#64748B]">{product.name}</p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-[#64748B] hover:bg-[#EFF3F7] hover:text-[#0F172A]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-bold text-[#334155]">Retail Price (₹)</label>
              <input
                type="number"
                min="0"
                required
                value={retailPrice}
                onChange={(e) => setRetailPrice(e.target.value)}
                className="w-full rounded-xl border border-[#E5EAF0] bg-[#F6F8FA] px-3 py-2 text-xs font-semibold text-[#0F172A] focus:border-[#0E7490] focus:bg-white focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-[#334155]">Wholesale (₹)</label>
              <input
                type="number"
                min="0"
                required
                value={wholesalePrice}
                onChange={(e) => setWholesalePrice(e.target.value)}
                className="w-full rounded-xl border border-[#E5EAF0] bg-[#F6F8FA] px-3 py-2 text-xs font-semibold text-[#0F172A] focus:border-[#0E7490] focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-bold text-[#334155]">Stock Units</label>
              <input
                type="number"
                min="0"
                required
                value={stock}
                onChange={(e) => setStock(e.target.value)}
                className="w-full rounded-xl border border-[#E5EAF0] bg-[#F6F8FA] px-3 py-2 text-xs font-semibold text-[#0F172A] focus:border-[#0E7490] focus:bg-white focus:outline-none"
              />
            </div>
            <div className="flex items-end pb-1">
              <label className="flex w-full cursor-pointer items-center gap-2 rounded-xl border border-[#E5EAF0] bg-[#F6F8FA] px-3 py-2 text-xs font-bold text-[#0F2942]">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="accent-[#0E7490]"
                />
                Visible in Shop
              </label>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-[#334155]">
              Push Alert on Save
            </label>
            <select
              value={notifyAudience}
              onChange={(e) => setNotifyAudience(e.target.value)}
              className="w-full rounded-xl border border-[#E5EAF0] bg-[#F6F8FA] px-3 py-2 text-xs font-semibold text-[#0F172A] focus:border-[#0E7490] focus:bg-white focus:outline-none"
            >
              <option value="none">Do not send push broadcast</option>
              <option value="all">Notify All Customers & Dealers</option>
              <option value="customers">Notify Customers Only</option>
              <option value="approved_dealers">Notify Approved Dealers Only</option>
            </select>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[#E5EAF0] px-3.5 py-2 text-xs font-bold text-[#475569] hover:bg-[#EFF3F7]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F2942] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#164E63] disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" />
              {saving ? "Saving..." : "Save Catalog"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
