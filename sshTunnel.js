// back/sshTunnel.js
import { spawn } from 'child_process';
import fs from 'fs';

class SSHTunnel {
  constructor() {
    this.tunnelProcess = null;
  }

  start() {
    if (process.env.NODE_ENV === 'production') {
      console.log('🔗 Setting up SSH tunnel to local MySQL...');
      
      // This would require your local machine to have a public IP or use services like ngrok
      // For production, consider using a cloud database instead
      console.log('⚠️  SSH tunneling from Render to local MySQL requires additional setup');
      console.log('💡 Consider using a cloud MySQL database for production');
    }
  }

  stop() {
    if (this.tunnelProcess) {
      this.tunnelProcess.kill();
    }
  }
}

export const sshTunnel = new SSHTunnel();