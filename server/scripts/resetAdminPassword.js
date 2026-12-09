import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load environment variables
dotenv.config({ path: join(__dirname, '../.env') });

// Connect to MongoDB
const connectDB = async () => {
  try {
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/lms');
    console.log('✅ MongoDB Connected');
  } catch (error) {
    console.error('❌ MongoDB Connection Error:', error);
    process.exit(1);
  }
};

// User Schema (minimal version needed for password update)
const userSchema = new mongoose.Schema({
  employeeId: String,
  email: String,
  username: String,
  password: String,
  role: String
}, { timestamps: true });

const User = mongoose.model('User', userSchema);

// Reset Admin Password
const resetAdminPassword = async () => {
  try {
    await connectDB();

    // Find admin user
    const admin = await User.findOne({ 
      employeeId: 'LC2025014',
      role: 'ADMIN' 
    });

    if (!admin) {
      console.log('❌ Admin user not found!');
      process.exit(1);
    }

    // Set new password (plain text - NO HASHING)
    const newPassword = 'Admin@123'; // Change this to your desired password
    
    admin.password = newPassword; // Stored as plain text
    await admin.save();

    console.log('\n✅ Password reset successful!');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log('📧 Email:', admin.email);
    console.log('👤 Username:', admin.username);
    console.log('🔑 New Password:', newPassword);
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

    process.exit(0);
  } catch (error) {
    console.error('❌ Error:', error);
    process.exit(1);
  }
};

resetAdminPassword();
