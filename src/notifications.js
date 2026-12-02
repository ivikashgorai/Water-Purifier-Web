import { addDoc, collection, serverTimestamp } from "firebase/firestore";
import { db } from "./firebase";

const EMAILJS_ENDPOINT = "https://api.emailjs.com/api/v1.0/email/send";
const EMAILJS_SERVICE_ID = "service_3d9cnif";
const EMAILJS_TEMPLATES = ["template_vzguptg", "template_a5rznld"];
const EMAILJS_USER_ID = "BkfGzgiBKuq60CAYr";
const EMAILJS_ACCESS_TOKEN = "olzYPRsPnqPdqkfD4VAyQ";

const TEXTBEE_ENDPOINT = "https://api.textbee.dev/api/v1/gateway/send-sms";
const TEXTBEE_API_KEY = "txb_56IDenXqINSPq8abIMhNcwqITX7NpGPX";

function formatIndianPhone(phone) {
  const cleaned = String(phone || "").replace(/[\s-]/g, "").trim();
  if (!cleaned) return "";
  if (/^\d{10}$/.test(cleaned)) {
    return `+91${cleaned}`;
  }
  return cleaned;
}

async function sendEmailViaEmailJs({ email, name, subjectRef, amount, statusLabel, details }) {
  const templateParams = {
    to_email: email,
    email,
    user_email: email,
    reply_to: email,
    to_name: name || "Customer",
    order_id: subjectRef || "",
    total_amount: String(amount ?? ""),
    payment_id: statusLabel || "",
    address: details || "",
  };

  let lastError = "";
  for (const templateId of EMAILJS_TEMPLATES) {
    const res = await fetch(EMAILJS_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        service_id: EMAILJS_SERVICE_ID,
        template_id: templateId,
        user_id: EMAILJS_USER_ID,
        accessToken: EMAILJS_ACCESS_TOKEN,
        template_params: templateParams,
      }),
    });

    if (res.ok) {
      return { ok: true };
    }
    const errText = await res.text().catch(() => "");
    lastError = `HTTP ${res.status}${errText ? `: ${errText}` : ""}`;
    if (res.status !== 400 && res.status !== 404) {
      break;
    }
  }
  return { ok: false, error: lastError };
}

async function sendSmsViaTextBee({ phone, smsText }) {
  const formattedPhone = formatIndianPhone(phone);
  if (!formattedPhone || !smsText) {
    return { ok: false, error: "Missing phone" };
  }

  const res = await fetch(TEXTBEE_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": TEXTBEE_API_KEY,
    },
    body: JSON.stringify({
      recipients: [formattedPhone],
      message: smsText,
    }),
  });

  if (res.ok) {
    return { ok: true };
  }
  const errText = await res.text().catch(() => "");
  return { ok: false, error: `HTTP ${res.status}${errText ? `: ${errText}` : ""}` };
}

async function queueFirestorePush({ userId, title, body, type, refId, routeTab }) {
  if (!userId || !title || !body) {
    return { ok: false, skipped: true };
  }
  await addDoc(collection(db, "users", userId, "notifications"), {
    title: String(title),
    body: String(body),
    type: String(type || "status_update"),
    refId: String(refId || ""),
    routeTab: typeof routeTab === "number" ? routeTab : -1,
    pushedToDevice: false,
    createdAt: serverTimestamp(),
  });
  return { ok: true };
}

async function sendRemoteFcmPush({ fcmToken, title, body, routeTab, data }) {
  if (!fcmToken || !title || !body) {
    return { ok: false, skipped: true };
  }
  const res = await fetch("/api/send-push", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      token: fcmToken,
      title,
      body,
      routeTab: typeof routeTab === "number" ? routeTab : -1,
      data: data || {},
    }),
  });
  const payload = await res.json().catch(() => ({}));
  if (res.ok && payload.ok) {
    return { ok: true };
  }
  if (payload.skipped) {
    return { ok: false, skipped: true, reason: payload.reason };
  }
  return { ok: false, error: payload.error || `HTTP ${res.status}` };
}

/**
 * Dispatches Push (Firestore + optional FCM HTTP v1), EmailJS email, and TextBee SMS
 * safely without blocking primary Firestore mutations.
 */
export async function notifyCustomer({
  userId,
  fcmToken,
  pushTitle,
  pushBody,
  pushType = "status_update",
  routeTab = -1,
  sendPush = true,
  email,
  phone,
  name,
  subjectRef,
  amount,
  statusLabel,
  details,
  smsText,
}) {
  const result = {
    pushQueued: false,
    fcmSent: false,
    pushSkipped: !sendPush || (!userId && !fcmToken),
    pushError: null,
    emailSent: false,
    smsSent: false,
    emailSkipped: !email,
    smsSkipped: !phone,
    emailError: null,
    smsError: null,
  };

  const tasks = [];
  const finalPushTitle = pushTitle || `AquaPure Update (${subjectRef || "Notice"})`;
  const finalPushBody = pushBody || statusLabel || details || "Your account has an update.";

  if (sendPush && userId) {
    tasks.push(
      queueFirestorePush({
        userId,
        title: finalPushTitle,
        body: finalPushBody,
        type: pushType,
        refId: subjectRef,
        routeTab,
      })
        .then((r) => {
          if (r.ok) result.pushQueued = true;
        })
        .catch((err) => {
          result.pushError = err?.message || "Push queue failed";
        })
    );
  }

  if (sendPush && fcmToken) {
    tasks.push(
      sendRemoteFcmPush({
        fcmToken,
        title: finalPushTitle,
        body: finalPushBody,
        routeTab,
        data: { refId: subjectRef || "", type: pushType },
      })
        .then((r) => {
          if (r.ok) result.fcmSent = true;
        })
        .catch(() => {
          // Non-fatal: Firestore live push listener already handles active/next-open delivery
        })
    );
  }

  if (email) {
    tasks.push(
      sendEmailViaEmailJs({ email, name, subjectRef, amount, statusLabel, details })
        .then((r) => {
          result.emailSent = r.ok;
          if (!r.ok) result.emailError = r.error || "Email failed";
        })
        .catch((err) => {
          result.emailError = err?.message || "Email failed";
        })
    );
  }

  if (phone && smsText) {
    tasks.push(
      sendSmsViaTextBee({ phone, smsText })
        .then((r) => {
          result.smsSent = r.ok;
          if (!r.ok) result.smsError = r.error || "SMS failed";
        })
        .catch((err) => {
          result.smsError = err?.message || "SMS failed";
        })
    );
  }

  try {
    await Promise.all(tasks);
  } catch (err) {
    console.error("Notification dispatch error:", err);
  }

  return result;
}

/**
 * Fans out an Admin announcement or Catalog update push to a list of users.
 */
export async function notifyUsersBatch({
  users,
  title,
  body,
  type = "announcement",
  refId = "",
  routeTab = 0,
}) {
  let queuedCount = 0;
  let fcmCount = 0;

  await Promise.all(
    (users || []).map(async (u) => {
      const uid = u.uid || u.id;
      if (!uid) return;
      try {
        const res = await queueFirestorePush({
          userId: uid,
          title,
          body,
          type,
          refId,
          routeTab,
        });
        if (res.ok) queuedCount += 1;
      } catch (err) {
        console.error("Batch push queue error:", err);
      }

      if (u.fcmToken) {
        try {
          const fcmRes = await sendRemoteFcmPush({
            fcmToken: u.fcmToken,
            title,
            body,
            routeTab,
            data: { type, refId },
          });
          if (fcmRes.ok) fcmCount += 1;
        } catch {
          // Ignore individual token errors
        }
      }
    })
  );

  return { queuedCount, fcmCount, totalTargets: (users || []).length };
}
