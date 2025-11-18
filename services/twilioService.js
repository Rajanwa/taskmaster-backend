// back/services/twilioService.js - FIXED VERSION
import twilio from 'twilio';

class TwilioService {
  constructor() {
    this.client = null;
    // FIX: Properly parse boolean values
    this.isEnabled = process.env.SMS_ENABLED === 'true';
    this.whatsappEnabled = process.env.WHATSAPP_ENABLED === 'true';
    this.forceRealSending = true;
    this.isTrialAccount = true;
    this.initialize();
  }

  initialize() {
    const accountSid = process.env.TWILIO_ACCOUNT_SID;
    const authToken = process.env.TWILIO_AUTH_TOKEN;

    console.log('🔧 Initializing Twilio Service...');
    console.log('📱 WhatsApp Enabled:', this.whatsappEnabled);
    console.log('📧 SMS Enabled:', this.isEnabled);
    console.log('🚀 Force Real Sending:', this.forceRealSending);

    if (accountSid && authToken) {
      this.client = twilio(accountSid, authToken);
      console.log('✅ Twilio service initialized successfully');
      
      this.checkAccountStatus();
    } else {
      console.warn('⚠️ Twilio credentials not found. WhatsApp/SMS notifications disabled.');
      this.isEnabled = false;
      this.whatsappEnabled = false;
    }

    // Log final status
    if (this.whatsappEnabled && this.client) {
      console.log('🎉 WhatsApp notifications are ENABLED and READY');
    } else {
      console.log('❌ WhatsApp notifications are DISABLED');
    }
  }

  async checkAccountStatus() {
    try {
      const account = await this.client.api.accounts(process.env.TWILIO_ACCOUNT_SID).fetch();
      this.isTrialAccount = account.type === 'Trial';
      console.log(`📱 Twilio Account Type: ${account.type}`);
      
      if (this.isTrialAccount) {
        console.log('💡 Trial account - forcing real WhatsApp sends');
      }
    } catch (error) {
      console.warn('⚠️ Could not check Twilio account status:', error.message);
    }
  }

  // Send WhatsApp message
  async sendWhatsApp(to, message) {
    // FIX: Check both WhatsApp enabled AND client exists
    if (!this.whatsappEnabled || !this.client) {
      console.log(`❌ WhatsApp DISABLED - Cannot send to ${to}`);
      console.log(`   WhatsApp Enabled: ${this.whatsappEnabled}`);
      console.log(`   Client Available: ${!!this.client}`);
      return { 
        success: false, 
        simulated: true, 
        platform: 'whatsapp',
        error: 'WhatsApp notifications are disabled' 
      };
    }

    try {
      // Validate and format WhatsApp number
      let formattedTo = this.formatWhatsAppNumber(to);
      if (!formattedTo) {
        return { success: false, error: 'Invalid WhatsApp number format' };
      }

      console.log(`📱 ATTEMPTING REAL WhatsApp to ${formattedTo}`);
      console.log(`💬 Message: ${message.substring(0, 50)}...`);
      
      const result = await this.client.messages.create({
        body: message,
        from: `whatsapp:${process.env.TWILIO_WHATSAPP_NUMBER}`,
        to: `whatsapp:${formattedTo}`
      });

      console.log('✅ WhatsApp sent successfully! SID:', result.sid);
      console.log('📱 Message status:', result.status);
      
      return { 
        success: true, 
        sid: result.sid, 
        platform: 'whatsapp',
        status: result.status,
        simulated: false
      };
    } catch (error) {
      console.error('❌ FAILED to send WhatsApp:', error.message);
      
      let userFriendlyError = error.message;
      let solution = '';
      
      if (error.message.includes('not a valid phone number')) {
        userFriendlyError = 'Invalid WhatsApp number format';
        solution = 'Ensure number is in E.164 format: +91XXXXXXXXXX';
      } else if (error.message.includes('unverified')) {
        userFriendlyError = 'Number not in WhatsApp sandbox';
        solution = 'Send "join [sandbox-phrase]" to +14155238886 on WhatsApp';
      } else if (error.code === 21408) {
        userFriendlyError = 'Not on allowed list for WhatsApp';
        solution = 'Add number to WhatsApp sandbox allowed list';
      }
      
      if (solution) {
        console.log('💡 Solution:', solution);
      }
      
      return { 
        success: false, 
        error: userFriendlyError,
        solution: solution,
        platform: 'whatsapp',
        code: error.code
      };
    }
  }

  // Format number for WhatsApp
  formatWhatsAppNumber(phone) {
    if (!phone) return null;
    
    // Remove any non-digit characters
    const cleaned = phone.replace(/\D/g, '');
    
    // Indian numbers: +91XXXXXXXXXX
    if (cleaned.length === 10) {
      return `+91${cleaned}`;
    }
    // Already with country code
    else if (cleaned.length === 12 && cleaned.startsWith('91')) {
      return `+${cleaned}`;
    }
    // Unknown format
    else {
      console.error('❌ Unsupported phone number format for WhatsApp:', phone);
      return null;
    }
  }

  // Send bulk WhatsApp messages
  async sendBulkWhatsApp(recipients, message, delayMs = 3000) {
    const results = [];

    for (let i = 0; i < recipients.length; i++) {
      const recipient = recipients[i];
      try {
        console.log(`\n📱 Processing ${i+1}/${recipients.length}: ${recipient.name}`);
        
        const result = await this.sendWhatsApp(recipient.phone, recipient.message || message);

        results.push({
          recipient: recipient.name || recipient.phone,
          success: result.success,
          simulated: result.simulated || false,
          platform: result.platform,
          error: result.error,
          solution: result.solution,
          sid: result.sid,
          status: result.status
        });

        // Add delay between messages
        if (i < recipients.length - 1) {
          console.log(`⏳ Waiting ${delayMs}ms before next message...`);
          await new Promise(resolve => setTimeout(resolve, delayMs));
        }
      } catch (error) {
        results.push({
          recipient: recipient.name || recipient.phone,
          success: false,
          platform: 'whatsapp',
          error: error.message
        });
      }
    }

    return results;
  }

  // Legacy methods
  async sendSMS(to, message) {
    console.log('📱 SMS method called, but using WhatsApp');
    return await this.sendWhatsApp(to, message);
  }

  async sendBulkSMS(recipients, message, delayMs = 3000) {
    console.log('📱 Bulk SMS method called, but using WhatsApp');
    return await this.sendBulkWhatsApp(recipients, message, delayMs);
  }
}

export const twilioService = new TwilioService();