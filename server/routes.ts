import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {
  app.post("/api/proxy/test-connection", async (req, res) => {
    const { serverUrl, apiToken, endpoint = "/api/agent/heartbeat" } = req.body;

    if (!serverUrl || !apiToken) {
      return res.status(400).json({
        success: false,
        error: "Missing serverUrl or apiToken",
        errorType: "validation",
      });
    }

    const targetUrl = `${serverUrl}${endpoint}`;
    const startTime = Date.now();

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10000);

      const response = await fetch(targetUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiToken}`,
        },
        body: JSON.stringify({
          hostname: "diagnostic-test",
          macAddress: "00:00:00:00:00:00",
          ipAddress: "0.0.0.0",
          timestamp: new Date().toISOString(),
          test_mode: true,
        }),
        signal: controller.signal,
        redirect: "manual",
      });

      clearTimeout(timeout);
      const duration = Date.now() - startTime;

      // Handle redirects - report them to user instead of following (which converts POST to GET)
      if (response.status >= 300 && response.status < 400) {
        const redirectLocation = response.headers.get("location");
        return res.json({
          success: false,
          statusCode: response.status,
          statusText: response.statusText,
          duration,
          error: `Server returned a redirect to: ${redirectLocation}. Please update the Server URL to use the redirect target directly.`,
          errorType: "redirect",
          redirectLocation,
          headers: Object.fromEntries(response.headers.entries()),
        });
      }

      let responseBody = null;
      const contentType = response.headers.get("content-type");
      if (contentType?.includes("application/json")) {
        try {
          responseBody = await response.json();
        } catch {
          responseBody = null;
        }
      } else {
        responseBody = await response.text();
      }

      res.json({
        success: response.ok,
        statusCode: response.status,
        statusText: response.statusText,
        duration,
        responseBody,
        errorType: response.ok ? null : getErrorType(response.status),
        headers: Object.fromEntries(response.headers.entries()),
      });
    } catch (error: any) {
      const duration = Date.now() - startTime;

      if (error.name === "AbortError") {
        return res.json({
          success: false,
          error: "Request timed out after 10 seconds",
          errorType: "timeout",
          duration,
        });
      }

      const errorMessage = error.message || "Unknown error";
      let errorType = "network";

      if (errorMessage.includes("ENOTFOUND") || errorMessage.includes("getaddrinfo")) {
        errorType = "dns";
      } else if (errorMessage.includes("ECONNREFUSED")) {
        errorType = "connection_refused";
      } else if (errorMessage.includes("ETIMEDOUT")) {
        errorType = "timeout";
      } else if (errorMessage.includes("certificate") || errorMessage.includes("SSL")) {
        errorType = "ssl";
      }

      res.json({
        success: false,
        error: errorMessage,
        errorType,
        duration,
      });
    }
  });

  app.post("/api/proxy/heartbeat", async (req, res) => {
    const { serverUrl, apiToken, hostname, macAddress, ipAddress } = req.body;

    if (!serverUrl || !apiToken) {
      return res.status(400).json({
        success: false,
        error: "Missing serverUrl or apiToken",
        errorType: "validation",
      });
    }

    const targetUrl = `${serverUrl}/api/agent/heartbeat`;
    const startTime = Date.now();

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10000);

      const response = await fetch(targetUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiToken}`,
        },
        body: JSON.stringify({
          hostname,
          macAddress,
          ipAddress,
          timestamp: new Date().toISOString(),
        }),
        signal: controller.signal,
        redirect: "manual",
      });

      clearTimeout(timeout);
      const duration = Date.now() - startTime;

      // Handle redirects - report them to user instead of following (which converts POST to GET)
      if (response.status >= 300 && response.status < 400) {
        const redirectLocation = response.headers.get("location");
        return res.status(response.status).json({
          success: false,
          statusCode: response.status,
          error: `Server returned a redirect to: ${redirectLocation}. Please update the Server URL to use the redirect target directly.`,
          errorType: "redirect",
          redirectLocation,
          duration,
        });
      }

      let responseBody = null;
      const contentType = response.headers.get("content-type");
      if (contentType?.includes("application/json")) {
        try {
          responseBody = await response.json();
        } catch {
          responseBody = null;
        }
      } else {
        responseBody = await response.text();
      }

      if (!response.ok) {
        return res.status(response.status).json({
          success: false,
          statusCode: response.status,
          error: responseBody?.message || response.statusText,
          errorType: getErrorType(response.status),
          duration,
        });
      }

      res.json({
        success: true,
        statusCode: response.status,
        duration,
        data: responseBody,
      });
    } catch (error: any) {
      const duration = Date.now() - startTime;
      handleProxyError(error, duration, res);
    }
  });

  app.post("/api/proxy/devices", async (req, res) => {
    const { serverUrl, apiToken, hostname, macAddress, devices } = req.body;

    if (!serverUrl || !apiToken) {
      return res.status(400).json({
        success: false,
        error: "Missing serverUrl or apiToken",
        errorType: "validation",
      });
    }

    const targetUrl = `${serverUrl}/api/agent/devices`;
    const startTime = Date.now();

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10000);

      const response = await fetch(targetUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiToken}`,
        },
        body: JSON.stringify({
          hostname,
          macAddress,
          devices,
        }),
        signal: controller.signal,
        redirect: "manual",
      });

      clearTimeout(timeout);
      const duration = Date.now() - startTime;

      // Handle redirects - report them to user instead of following (which converts POST to GET)
      if (response.status >= 300 && response.status < 400) {
        const redirectLocation = response.headers.get("location");
        return res.status(response.status).json({
          success: false,
          statusCode: response.status,
          error: `Server returned a redirect to: ${redirectLocation}. Please update the Server URL to use the redirect target directly.`,
          errorType: "redirect",
          redirectLocation,
          duration,
        });
      }

      let responseBody = null;
      const contentType = response.headers.get("content-type");
      if (contentType?.includes("application/json")) {
        try {
          responseBody = await response.json();
        } catch {
          responseBody = null;
        }
      } else {
        responseBody = await response.text();
      }

      if (!response.ok) {
        return res.status(response.status).json({
          success: false,
          statusCode: response.status,
          error: responseBody?.message || response.statusText,
          errorType: getErrorType(response.status),
          duration,
        });
      }

      res.json({
        success: true,
        statusCode: response.status,
        duration,
        data: responseBody,
      });
    } catch (error: any) {
      const duration = Date.now() - startTime;
      handleProxyError(error, duration, res);
    }
  });

  return httpServer;
}

function getErrorType(statusCode: number): string {
  if (statusCode === 401 || statusCode === 403) return "auth";
  if (statusCode === 404) return "not_found";
  if (statusCode >= 500) return "server_error";
  if (statusCode >= 400) return "client_error";
  return "unknown";
}

function handleProxyError(error: any, duration: number, res: any) {
  if (error.name === "AbortError") {
    return res.status(504).json({
      success: false,
      error: "Request timed out after 10 seconds",
      errorType: "timeout",
      duration,
    });
  }

  const errorMessage = error.message || "Unknown error";
  let errorType = "network";

  if (errorMessage.includes("ENOTFOUND") || errorMessage.includes("getaddrinfo")) {
    errorType = "dns";
  } else if (errorMessage.includes("ECONNREFUSED")) {
    errorType = "connection_refused";
  } else if (errorMessage.includes("ETIMEDOUT")) {
    errorType = "timeout";
  } else if (errorMessage.includes("certificate") || errorMessage.includes("SSL")) {
    errorType = "ssl";
  }

  res.status(502).json({
    success: false,
    error: errorMessage,
    errorType,
    duration,
  });
}
