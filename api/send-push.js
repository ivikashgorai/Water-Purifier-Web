import crypto from "crypto";

function base64Url(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input, "utf8");
  return buf
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

async function getGoogleAccessToken(serviceAccount) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = base64Url(
    JSON.stringify({
      iss: serviceAccount.client_email,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    })
  );

  const unsignedJwt = `${header}.${claim}`;
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(unsignedJwt);
  signer.end();
  const signature = base64Url(signer.sign(serviceAccount.private_key));
  const assertion = `${unsignedJwt}.${signature}`;

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`OAuth token exchange failed (${res.status}): ${errText}`);
  }
  const json = await res.json();
  return json.access_token;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const { token, title, body, routeTab, data } = req.body || {};
  if (!token || !title || !body) {
    return res.status(400).json({ ok: false, error: "Missing token, title, or body" });
  }

  const rawSa = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!rawSa) {
    return res.status(200).json({
      ok: false,
      skipped: true,
      reason: "FIREBASE_SERVICE_ACCOUNT_JSON not configured on server (using Firestore live push fallback)",
    });
  }

  try {
    const serviceAccount = JSON.parse(rawSa);
    const projectId = serviceAccount.project_id || "water-purifier-da686";
    const accessToken = await getGoogleAccessToken(serviceAccount);

    const fcmPayload = {
      message: {
        token: String(token),
        notification: {
          title: String(title),
          body: String(body),
        },
        data: {
          title: String(title),
          body: String(body),
          routeTab: String(typeof routeTab === "number" ? routeTab : -1),
          ...(data && typeof data === "object"
            ? Object.fromEntries(
                Object.entries(data).map(([k, v]) => [String(k), String(v ?? "")])
              )
            : {}),
        },
        android: {
          priority: "HIGH",
          notification: {
            channel_id: "aquapure_alerts",
            sound: "default",
            notification_priority: "PRIORITY_HIGH",
          },
        },
      },
    };

    const fcmRes = await fetch(
      `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(fcmPayload),
      }
    );

    if (!fcmRes.ok) {
      const errText = await fcmRes.text().catch(() => "");
      return res.status(502).json({
        ok: false,
        error: `FCM HTTP ${fcmRes.status}: ${errText}`,
      });
    }

    const responseData = await fcmRes.json().catch(() => ({}));
    return res.status(200).json({ ok: true, messageName: responseData.name || null });
  } catch (err) {
    console.error("FCM send-push error:", err);
    return res.status(500).json({ ok: false, error: err?.message || "Push dispatch failed" });
  }
}
