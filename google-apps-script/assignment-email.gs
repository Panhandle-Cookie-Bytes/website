function installQuizAssignmentEmailTrigger() {
  const handler = "processQuizAssignmentEmails";
  const existing = ScriptApp.getProjectTriggers().some(
    (trigger) => trigger.getHandlerFunction() === handler,
  );
  if (!existing) {
    ScriptApp.newTrigger(handler).timeBased().everyMinutes(5).create();
  }
}

function processQuizAssignmentEmails() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;

  try {
    const properties = PropertiesService.getScriptProperties();
    const projectUrl = requireProperty_(properties, "SUPABASE_URL").replace(/\/+$/, "");
    const serviceRoleKey = requireProperty_(properties, "SUPABASE_SERVICE_ROLE_KEY");
    const siteUrl = requireProperty_(properties, "SITE_URL").replace(/\/+$/, "");
    const senderName = properties.getProperty("EMAIL_SENDER_NAME") || "Robotics Quizzes";
    if (!/^https:\/\/[^/]+$/i.test(projectUrl) || !/^https?:\/\/[^/]+$/i.test(siteUrl)) {
      throw new Error("SUPABASE_URL and SITE_URL must be origin URLs without a path.");
    }

    const assignments = supabaseRequest_(
      projectUrl,
      serviceRoleKey,
      "/rest/v1/team_quiz_member_assignments"
        + "?select=id,team_id,quiz_id,assigned_to_user_id,due_at,email_sent_at,email_last_attempt_at"
        + "&email_sent_at=is.null&order=assigned_at.asc&limit=25",
    );
    const now = Date.now();
    const retryDelayMs = 15 * 60 * 1000;
    let remainingQuota = MailApp.getRemainingDailyQuota();

    for (const assignment of assignments) {
      const lastAttempt = assignment.email_last_attempt_at
        ? Date.parse(assignment.email_last_attempt_at)
        : 0;
      if (lastAttempt && now - lastAttempt < retryDelayMs) continue;
      if (remainingQuota <= 0) {
        console.warn("Google MailApp daily recipient quota is exhausted; remaining assignments will retry later.");
        break;
      }

      const assignmentPath = "/rest/v1/team_quiz_member_assignments?id=eq."
        + encodeURIComponent(assignment.id);
      try {
        supabaseRequest_(projectUrl, serviceRoleKey, assignmentPath, {
          method: "PATCH",
          payload: {
            email_last_attempt_at: new Date().toISOString(),
            email_last_error: null,
          },
        });

        const recipient = supabaseRequest_(
          projectUrl,
          serviceRoleKey,
          "/auth/v1/admin/users/" + encodeURIComponent(assignment.assigned_to_user_id),
        );
        const targetEmail = recipient.email;
        if (!targetEmail) throw new Error("The assigned account has no email address.");

        const [quizRows, teamRows, profileRows] = [
          supabaseRequest_(
            projectUrl,
            serviceRoleKey,
            "/rest/v1/quizzes?select=title&id=eq." + encodeURIComponent(assignment.quiz_id) + "&limit=1",
          ),
          supabaseRequest_(
            projectUrl,
            serviceRoleKey,
            "/rest/v1/teams?select=name&id=eq." + encodeURIComponent(assignment.team_id) + "&limit=1",
          ),
          supabaseRequest_(
            projectUrl,
            serviceRoleKey,
            "/rest/v1/profiles?select=display_name&id=eq."
              + encodeURIComponent(assignment.assigned_to_user_id) + "&limit=1",
          ),
        ];
        const quiz = quizRows[0];
        const team = teamRows[0];
        const displayName = profileRows[0]?.display_name || "there";
        if (!quiz || !team) throw new Error("The assigned quiz or team could not be found.");

        const quizUrl = siteUrl + "/quizzes/" + encodeURIComponent(assignment.quiz_id);
        const dueLabel = assignment.due_at
          ? Utilities.formatDate(new Date(assignment.due_at), "UTC", "MMM d, yyyy h:mm a") + " UTC"
          : "No due date";
        const safeName = escapeHtml_(displayName);
        const safeTitle = escapeHtml_(quiz.title);
        const safeTeam = escapeHtml_(team.name);
        const safeDue = escapeHtml_(dueLabel);
        const safeUrl = escapeHtml_(quizUrl);

        MailApp.sendEmail({
          to: targetEmail,
          subject: "Quiz assigned: " + quiz.title,
          name: senderName,
          body: "Hi " + displayName + ",\n\n"
            + quiz.title + " was assigned to you by " + team.name + ".\n"
            + "Due: " + dueLabel + "\n\nOpen the quiz: " + quizUrl,
          htmlBody: "<p>Hi " + safeName + ",</p><p><strong>" + safeTitle
            + "</strong> was assigned to you by " + safeTeam + ".</p><p>Due: "
            + safeDue + "</p><p><a href=\"" + safeUrl + "\">Open the quiz</a></p>",
        });

        supabaseRequest_(projectUrl, serviceRoleKey, assignmentPath, {
          method: "PATCH",
          payload: {
            email_sent_at: new Date().toISOString(),
            email_last_error: null,
          },
        });
        remainingQuota -= 1;
      } catch (error) {
        const message = String(error && error.message ? error.message : error).slice(0, 1000);
        try {
          supabaseRequest_(projectUrl, serviceRoleKey, assignmentPath, {
            method: "PATCH",
            payload: { email_last_error: message },
          });
        } catch (recordError) {
          console.error("Could not record email failure for assignment " + assignment.id + ".", recordError);
        }
        console.error("Could not send assignment email " + assignment.id + ".", message);
      }
    }
  } finally {
    lock.releaseLock();
  }
}

function supabaseRequest_(projectUrl, serviceRoleKey, path, options) {
  const requestOptions = Object.assign({
    method: "GET",
    contentType: "application/json",
    headers: {
      apikey: serviceRoleKey,
      Authorization: "Bearer " + serviceRoleKey,
    },
    muteHttpExceptions: true,
  }, options || {});
  if (requestOptions.payload) requestOptions.payload = JSON.stringify(requestOptions.payload);

  const response = UrlFetchApp.fetch(projectUrl + path, requestOptions);
  const status = response.getResponseCode();
  const body = response.getContentText();
  if (status < 200 || status >= 300) {
    throw new Error("Supabase request failed (" + status + "): " + body.slice(0, 500));
  }
  if (!body) return null;
  return JSON.parse(body);
}

function requireProperty_(properties, name) {
  const value = properties.getProperty(name);
  if (!value) throw new Error("Add the " + name + " script property before running this function.");
  return value;
}

function escapeHtml_(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;",
  })[character]);
}
