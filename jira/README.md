# HAAS in Jira

`haas-jira-import.csv` holds the whole project as Jira issues: 71 issues in all.
- **15 epics:** the 16 phases (11–13 share one epic) plus the UI work.
- **45 stories**, marked Done.
- **5 bugs** found during testing, marked Done.
- **6 tasks still to do**, for the demo.

## Import (Jira Cloud, about 10 minutes)

1. **Create the site and project.** On atlassian.com, start Jira (free for up to 10 people). Create a **Scrum** project named **HAAS**, with the key `HAAS`.
2. **Invite the team.** Project settings → People → add your teammates by email.
3. **Import the file.** Go to **Filters → View all issues → ••• (top right) → Import issues from CSV**. On a company-managed project you can also use Settings → System → External system import → CSV.
   - Choose `haas-jira-import.csv` and pick the **HAAS** project.
   - Map the columns:

     | CSV column | Jira field |
     |---|---|
     | Issue Id | Issue ID |
     | Parent Id | Parent |
     | Issue Type | Issue Type |
     | Summary | Summary |
     | Description | Description |
     | Status | Status |
     | Labels | Labels |
     | Story Points | Story point estimate |

   - Issues are imported unassigned; assign them on the board afterwards.
4. **Start a sprint.** On the board, the 6 To Do tasks are in the backlog. Create a sprint called **"Demo sprint"**, drag them in, and click **Start sprint**.

## Day to day

- Move cards **To Do → In Progress → Done** as work happens.
- New bug or idea: **Create**, choose Bug or Story, and link it to its epic.
- Filter by label to see one phase, e.g. `labels = phase-5`.
- If the code goes to GitHub, install **GitHub for Jira**. Commit messages that mention an issue key (e.g. `HAAS-23 fix room card`) then show up on that issue.
