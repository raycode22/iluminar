"use client";

import { useId, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { isUnavailableFailure, readApiFailure } from "@/app/_lib/api-errors";
import { AccountSection } from "./account-section";

const targetTypes = [
  "article",
  "story",
  "source",
  "entity",
  "relationship",
  "framing",
  "claim",
  "coverage",
] as const;

type Notice = {
  tone: "success" | "error";
  message: string;
  signIn?: boolean;
};

export function AccountFeedback({ defaultEmail }: { defaultEmail: string }) {
  const fieldId = useId();
  const messageHintId = `${fieldId}-message-hint`;
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState("");
  const [targetType, setTargetType] = useState("");
  const [targetId, setTargetId] = useState("");
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice(null);
    const trimmed = message.trim();
    if (trimmed.length < 10) {
      setNotice({
        tone: "error",
        message: "Describe the feedback in at least 10 characters.",
      });
      return;
    }
    if (targetType && !targetId.trim()) {
      setNotice({
        tone: "error",
        message: "Enter the record identifier for the targeted correction.",
      });
      return;
    }
    setPending(true);
    try {
      const response = await fetch("/api/account/feedback", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify({
          message: trimmed,
          ...(subject.trim() ? { subject: subject.trim() } : {}),
          ...(email.trim() ? { email: email.trim() } : {}),
          ...(targetType ? { targetType, targetId: targetId.trim() } : {}),
        }),
      });
      if (response.ok) {
        setSubject("");
        setMessage("");
        setTargetType("");
        setTargetId("");
        setNotice({
          tone: "success",
          message: targetType
            ? "Your correction request was recorded for review."
            : "Your feedback was received.",
        });
        return;
      }
      const failure = await readApiFailure(response);
      if (failure.status === 401) {
        setNotice({
          tone: "error",
          message: "Your session has ended. Sign in again to send feedback.",
          signIn: true,
        });
        return;
      }
      if (failure.status === 403) {
        setNotice({
          tone: "error",
          message: "This account is not allowed to send feedback.",
        });
        return;
      }
      if (failure.status === 400) {
        setNotice({
          tone: "error",
          message:
            "The feedback was rejected. Check the message and record identifier.",
        });
        return;
      }
      if (failure.status === 429) {
        setNotice({
          tone: "error",
          message: "Too many submissions. Wait a few minutes and try again.",
        });
        return;
      }
      if (failure.status === 501) {
        setNotice({
          tone: "error",
          message:
            failure.message ??
            "Feedback storage is not available in this deployment yet.",
        });
        return;
      }
      setNotice({
        tone: "error",
        message: isUnavailableFailure(failure)
          ? "The account service is not available in this deployment yet."
          : "The feedback could not be sent. Try again.",
      });
    } catch {
      setNotice({
        tone: "error",
        message: "The feedback could not be sent. Try again.",
      });
    } finally {
      setPending(false);
    }
  }

  return (
    <AccountSection
      id="account-feedback-heading"
      title="Feedback and corrections"
      description="Report a problem, or point at a specific record to open a correction dispute. Targeted corrections are reviewed with their evidence; feedback alone does not change a record."
    >
      <form className="grid gap-3" onSubmit={onSubmit}>
        <label className="grid gap-1 text-sm">
          Subject (optional)
          <input
            className="input input-bordered"
            name="subject"
            type="text"
            maxLength={200}
            value={subject}
            onChange={(event) => setSubject(event.target.value)}
          />
        </label>
        <div className="grid gap-1">
          <label className="grid gap-1 text-sm">
            Message
            <textarea
              className="textarea textarea-bordered"
              name="message"
              required
              minLength={10}
              maxLength={3000}
              rows={4}
              aria-describedby={messageHintId}
              value={message}
              onChange={(event) => setMessage(event.target.value)}
            />
          </label>
          <span id={messageHintId} className="text-xs opacity-70">
            10–3000 characters. Do not include passwords or session tokens.
          </span>
        </div>
        <label className="grid gap-1 text-sm">
          Reply email (optional)
          <input
            className="input input-bordered"
            name="email"
            type="email"
            autoComplete="email"
            maxLength={320}
            placeholder={defaultEmail}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-sm">
            About a specific record (optional)
            <select
              className="select select-bordered"
              name="targetType"
              value={targetType}
              onChange={(event) => {
                const value = event.target.value;
                setTargetType(value);
                if (!value) setTargetId("");
              }}
            >
              <option value="">General feedback</option>
              {targetTypes.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            Record identifier
            <input
              className="input input-bordered"
              name="targetId"
              type="text"
              maxLength={64}
              disabled={!targetType}
              required={targetType !== ""}
              placeholder="UUID of the record"
              value={targetId}
              onChange={(event) => setTargetId(event.target.value)}
            />
          </label>
        </div>
        <button
          className="btn-reader justify-self-start"
          type="submit"
          disabled={pending}
        >
          {pending ? "Sending…" : "Send feedback"}
        </button>
      </form>

      {notice ? (
        <p
          role={notice.tone === "error" ? "alert" : "status"}
          className={`registry-message m-0${notice.tone === "error" ? " registry-error" : " registry-message-success"}`}
        >
          {notice.message}{" "}
          {notice.signIn ? (
            <Link className="link" href="/login?next=%2Faccount">
              Sign in
            </Link>
          ) : null}
        </p>
      ) : null}
    </AccountSection>
  );
}
