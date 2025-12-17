# Dockerfile
FROM node:20-alpine

# Create app directory
WORKDIR /app

# Copy package manifests
COPY package*.json ./

# Install dependencies (no dev/test separation here because we need prisma CLI & client)
RUN npm ci --omit=dev=false

# Copy the rest of the project
COPY . .

# Build Prisma client (and run any generate step if needed)
RUN npx prisma generate

# Expose port for the app
EXPOSE 3000

# Default command: run the HTTP server
CMD ["node", "src/server.js"]
