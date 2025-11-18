// back/services/misReminderService.js - COMPLETE WHATSAPP VERSION
import { twilioService } from './twilioService.js';
import mysql from 'mysql2/promise';

class MISReminderService {
  constructor() {
    this.isRunning = false;
  }

  // Get connection pool for a specific company database
  getConnectionPool(databaseName) {
    return mysql.createPool({
      host: '192.168.1.171',
      user: 'SRA',
      password: '123',
      
      database: databaseName,
      connectionLimit: 5
    });
  }

  // Get all company databases from main database
  async getAllCompanyDatabases() {
    try {
      const mainPool = mysql.createPool({
      host: '192.168.1.171',
      user: 'SRA',
      password: '123',
      
        database: 'task_master'
      });

      const [companies] = await mainPool.execute(
        'SELECT DatabaseName FROM company_details WHERE Status = "active"'
      );
      
      await mainPool.end();
      return companies.map(company => company.DatabaseName);
    } catch (error) {
      console.error('❌ Error fetching company databases:', error);
      return [];
    }
  }

  // Get users who haven't submitted MIS for today
  async getUsersWithoutMIS(companyDatabase) {
    const pool = this.getConnectionPool(companyDatabase);
    const today = new Date().toISOString().split('T')[0];

    try {
      // Get all active users with role 'user'
      const [users] = await pool.execute(`
        SELECT id, name, mobile, email 
        FROM users 
        WHERE role = 'user' AND status = 'active' AND mobile IS NOT NULL
      `);

      if (users.length === 0) {
        return [];
      }

      // Get users who have submitted MIS today
      const [misEntries] = await pool.execute(
        'SELECT DISTINCT userId FROM mis_entries WHERE date = ?',
        [today]
      );

      const usersWithMIS = new Set(misEntries.map(entry => entry.userId));
      
      // Filter users who haven't submitted MIS
      const usersWithoutMIS = users.filter(user => !usersWithMIS.has(user.id));
      
      console.log(`📊 ${companyDatabase}: ${usersWithoutMIS.length} users without MIS out of ${users.length} total users`);
      
      return usersWithoutMIS;
    } catch (error) {
      console.error(`❌ Error checking MIS for ${companyDatabase}:`, error);
      return [];
    } finally {
      await pool.end();
    }
  }

  // Generate WhatsApp-friendly reminder message
  generateWhatsAppMessage(userName) {
    const currentDate = new Date().toLocaleDateString('en-IN', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    });

    return `🔄 *TaskMaster MIS Reminder*

👤 *User:* ${userName}
📅 *Date:* ${currentDate}

📋 You haven't submitted your MIS report for today. 

⏰ Please submit it at your earliest convenience to avoid missing the daily deadline.

Thank you,
*TaskMaster System*

`;
  }

  // Send MIS reminders via WhatsApp
  async sendMISReminders() {
    console.log('🕕 Starting MIS WhatsApp reminder process...');
    const startTime = Date.now();

    try {
      const companyDatabases = await this.getAllCompanyDatabases();
      console.log(`🏢 Processing ${companyDatabases.length} companies for WhatsApp reminders`);

      let totalRemindersSent = 0;
      let totalUsersNotified = 0;

      for (const database of companyDatabases) {
        console.log(`\n🔍 Checking company: ${database}`);
        
        const usersWithoutMIS = await this.getUsersWithoutMIS(database);
        
        if (usersWithoutMIS.length === 0) {
          console.log(`✅ All users in ${database} have submitted MIS`);
          continue;
        }

        console.log(`📱 Sending WhatsApp reminders to ${usersWithoutMIS.length} users in ${database}`);

        // Prepare recipients for WhatsApp
        const recipients = usersWithoutMIS
          .filter(user => user.mobile && user.mobile.trim().length >= 10)
          .map(user => ({
            name: user.name,
            phone: user.mobile,
            message: this.generateWhatsAppMessage(user.name)
          }));

        if (recipients.length === 0) {
          console.log(`⚠️ No valid mobile numbers found for ${database}`);
          continue;
        }

        // Send WhatsApp reminders
        const results = await twilioService.sendBulkWhatsApp(recipients, '', 2000); // 2 second delay
        
        const successfulSends = results.filter(r => r.success).length;
        const failedSends = results.filter(r => !r.success).length;

        totalRemindersSent += recipients.length;
        totalUsersNotified += successfulSends;

        console.log(`📊 ${database} WhatsApp Results: ${successfulSends} sent, ${failedSends} failed`);

        // Log detailed results
        results.forEach(result => {
          if (result.success) {
            if (result.simulated) {
              console.log(`   ✅ SIMULATED: ${result.recipient}`);
            } else {
              console.log(`   ✅ WhatsApp sent to: ${result.recipient} (${result.sid})`);
            }
          } else {
            console.log(`   ❌ Failed: ${result.recipient} - ${result.error}`);
          }
        });
      }

      const duration = Date.now() - startTime;
      console.log(`\n🎉 MIS WhatsApp reminder process completed in ${duration}ms`);
      console.log(`📈 Summary: ${totalRemindersSent} reminders attempted, ${totalUsersNotified} users notified via WhatsApp across ${companyDatabases.length} companies`);

      return {
        success: true,
        platform: 'whatsapp',
        companiesProcessed: companyDatabases.length,
        remindersAttempted: totalRemindersSent,
        usersNotified: totalUsersNotified,
        duration: duration
      };

    } catch (error) {
      console.error('❌ Error in MIS WhatsApp reminder process:', error);
      return {
        success: false,
        platform: 'whatsapp',
        error: error.message
      };
    }
  }

  // Test function for WhatsApp
  async testWhatsAppReminder(companyDatabase, testPhoneNumber = null) {
    console.log('🧪 Testing WhatsApp reminder...');

    try {
      const usersWithoutMIS = await this.getUsersWithoutMIS(companyDatabase);
      
      if (testPhoneNumber) {
        // Send test to specific number
        const testMessage = this.generateWhatsAppMessage('Test User');
        const result = await twilioService.sendWhatsApp(testPhoneNumber, testMessage);
        
        return {
          test: true,
          platform: 'whatsapp',
          phone: testPhoneNumber,
          message: testMessage,
          result: result
        };
      }

      return {
        test: true,
        platform: 'whatsapp',
        usersWithoutMIS: usersWithoutMIS.length,
        totalUsers: usersWithoutMIS.length,
        sampleMessage: this.generateWhatsAppMessage('Test User')
      };

    } catch (error) {
      console.error('❌ WhatsApp test failed:', error);
      return {
        test: false,
        platform: 'whatsapp',
        error: error.message
      };
    }
  }
}

export const misReminderService = new MISReminderService();