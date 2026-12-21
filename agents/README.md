# Unspoilt agents

Scheduled Claude tasks run these and write the results to the Unspoilt HQ dashboard.

- `downloads.py`: adds up GitHub download counts across every build (Android APK, computer extension, iPhone setup copies, other files).
- `health.py`: checks the latest build on main, that the latest release has every download file, and open user reports.
- The improver agent works on a branch `improver/<date>` and opens a pull request. It never pushes to main, so nothing reaches users until it's merged.
