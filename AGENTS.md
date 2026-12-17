<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

## Flutter mobile (`mobile/`)

- Android builds require **JDK 17** (`brew install openjdk@17`, then `flutter config --jdk-dir=/opt/homebrew/opt/openjdk@17`) — newer JDKs break the Gradle build.
