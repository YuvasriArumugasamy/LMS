import mongoose from 'mongoose';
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

// User Schema (minimal version)
const userSchema = new mongoose.Schema({
  employeeId: String,
  firstName: String,
  lastName: String,
  email: String,
  username: String,
  password: String,
  role: String
}, { timestamps: true });

const User = mongoose.model('User', userSchema);

// Set Plain Text Passwords for All Users
const setPlainTextPasswords = async () => {
  try {
    await connectDB();

    // Get all users
    const users = await User.find({ isDeleted: { $ne: true } });

    if (users.length === 0) {
      console.log('❌ No users found!');
      process.exit(1);
    }

    console.log(`\n📋 Found ${users.length} users. Setting plain text passwords...\n`);
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

    const results = [];

    // Set password for each user
    for (const user of users) {
      // Password pattern: First 2 letters of firstName + employeeId
      // Example: Nova + LC2025014 = NoLC2025014
      const firstNamePrefix = user.firstName ? user.firstName.substring(0, 2) : 'Us';
      const newPassword = `${firstNamePrefix}${user.employeeId}`;
      
      user.password = newPassword;
      await user.save();

      results.push({
        employeeId: user.employeeId,
        name: `${user.firstName} ${user.lastName}`,
        username: user.username,
        email: user.email,
        role: user.role,
        password: newPassword
      });

      console.log(`✅ ${user.employeeId} | ${user.firstName} ${user.lastName} | Password: ${newPassword}`);
    }

    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log(`\n✅ Successfully updated ${results.length} user passwords!\n`);

    // Print summary table
    console.log('📊 PASSWORD SUMMARY:');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');
    
    results.forEach(r => {
      console.log(`Employee ID: ${r.employeeId}`);
      console.log(`Name: ${r.name}`);
      console.log(`Username: ${r.username}`);
      console.log(`Email: ${r.email}`);
      console.log(`Role: ${r.role}`);
      console.log(`Password: ${r.password}`);
      console.log('─────────────────────────────────────────────────────────────────────\n');
    });

    process.exit(0);
  } catch (error) {
    console.error('❌ Error:', error);
    process.exit(1);
  }
};

setPlainTextPasswords();
