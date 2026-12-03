# Use the official Node.js image as the base
FROM node:22

# Set the working directory inside the container
WORKDIR /app

# Copy the package.json and package-lock.json files
COPY package*.json ./

# Install the app dependencies
RUN npm install

# The yt-dlp binary installed by @distube/yt-dlp requires Python on Linux.
RUN apt-get update && apt-get install -y --no-install-recommends python3

# Copy the rest of the project files
COPY . .

# Expose the port your app runs on (if needed)
EXPOSE 3000

# Start your bot application
CMD ["node", "src/index.js"]
