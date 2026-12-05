const express = require("express");
const Order = require("../models/Order");
const Product = require("../models/product");
const mongoose = require("mongoose");
const { authenticate } = require("../middleware/auth");
const { authenticateAdmin } = require("../middleware/adminAuth");

const router = express.Router();


// =======================
// Create Order
// =======================
router.post("/", async (req, res) => {
    try {
        const { id, user, customer, items, payment, screenshot, discount } = req.body;

        // ✅ التحقق من البيانات الأساسية
        if (!customer || !customer.name || !customer.phone || !customer.address) {
            return res.status(400).json({
                success: false,
                message: "Please fill all customer information"
            });
        }

        if (!items || items.length === 0) {
            return res.status(400).json({
                success: false,
                message: "Order must have at least one item"
            });
        }

        if (id) {
            const existing = await Order.findOne({ id });
            if (existing) {
                return res.status(200).json({ success: true, message: "Order already created", order: existing, duplicate: true });
            }
        }

        const verifiedItems = [];
        for (const item of items) {
            if (!item.id || !Number.isInteger(Number(item.quantity)) || Number(item.quantity) < 1) {
                return res.status(400).json({ success: false, message: "Invalid cart item" });
            }
            if (!mongoose.Types.ObjectId.isValid(item.id)) {
                return res.status(400).json({ success: false, message: "Invalid product ID" });
            }
            const product = await Product.findById(item.id);
            if (!product) {
                return res.status(404).json({ success: false, message: "Product not found" });
            }
            const quantity = Number(item.quantity);
            if (product.stock < quantity) {
                return res.status(400).json({ success: false, message: `Insufficient stock for ${product.name}` });
            }
            verifiedItems.push({
                id: product._id.toString(),
                name: product.name,
                price: product.price,
                quantity,
                image: product.images?.[0] || product.image || ""
            });
        }

        const subtotal = verifiedItems.reduce((sum, item) => sum + item.price * item.quantity, 0);
        const baseShipping = subtotal >= 2000 ? 0 : 50;
        const codFee = payment === "cash" ? 15 : 0;
        const shipping = baseShipping + codFee;
        const verifiedDiscount = Math.min(Math.max(Number(discount) || 0, 0), subtotal);
        const total = subtotal + shipping - verifiedDiscount;

        let orderUser = null;
        if (user && mongoose.Types.ObjectId.isValid(user)) {
            orderUser = user;
        }

        const order = new Order({
            id: id || 'ORD-' + Date.now(),
            user: orderUser,
            customer,
            items,
            payment: payment || "cash",
            screenshot: screenshot || null,
            subtotal: subtotal || 0,
            shipping: baseShipping,
            discount: verifiedDiscount,
            total,
            status: "pending"
        });

        const decrementedItems = [];
        for (const item of verifiedItems) {
            const decremented = await Product.findOneAndUpdate(
                { _id: item.id, stock: { $gte: item.quantity } },
                { $inc: { stock: -item.quantity, sold: item.quantity } },
                { new: true }
            );
            if (!decremented) {
                for (const previous of decrementedItems) {
                    await Product.findByIdAndUpdate(previous.id, {
                        $inc: { stock: previous.quantity, sold: -previous.quantity }
                    });
                }
                return res.status(400).json({
                    success: false,
                    message: `Insufficient stock for ${item.name}`
                });
            }
            decrementedItems.push(item);
        }
        await order.save();

        res.status(201).json({
            success: true,
            message: "Order Created Successfully",
            order
        });

    } catch (err) {
        console.log("CREATE ORDER ERROR:", err);
        res.status(500).json({
            success: false,
            message: "Server Error"
        });
    }
});


// =======================
// Get All Orders (Admin)
// =======================
router.get("/", authenticateAdmin, async (req, res) => {
    try {
        const orders = await Order.find().sort({ createdAt: -1 });
        res.json(orders);
    } catch (err) {
        console.log("GET ALL ORDERS ERROR:", err);
        res.status(500).json({
            success: false,
            message: "Server Error"
        });
    }
});


// =======================
// Get User Orders
// =======================
router.get("/user/:id", authenticate, async (req, res) => {
    try {
        if (req.user.role !== "admin" && req.user._id.toString() !== req.params.id) {
            return res.status(403).json({ success: false, message: "Forbidden" });
        }
        const orders = await Order.find({ user: req.params.id }).sort({ createdAt: -1 });
        res.json(orders);
    } catch (err) {
        console.log("GET USER ORDERS ERROR:", err);
        res.status(500).json({
            success: false,
            message: "Server Error"
        });
    }
});


// =======================
// Update Order Status
// =======================
router.put("/:id/status", authenticateAdmin, async (req, res) => {
    try {
        const { status } = req.body;

        if (!status) {
            return res.status(400).json({
                success: false,
                message: "Status is required"
            });
        }
        if (!["pending", "confirmed", "shipped", "delivered", "cancelled"].includes(status)) {
            return res.status(400).json({ success: false, message: "Invalid status" });
        }

        const order = await Order.findOneAndUpdate(
            { id: req.params.id },
            { status },
            { new: true }
        );

        if (!order) {
            return res.status(404).json({
                success: false,
                message: "Order Not Found"
            });
        }

        res.json({
            success: true,
            message: "Order Status Updated",
            order
        });

    } catch (err) {
        console.log("UPDATE ORDER STATUS ERROR:", err);
        res.status(500).json({
            success: false,
            message: "Server Error"
        });
    }
});

// =======================
// Customer Cancel Order
// =======================
router.put("/:id/cancel", authenticate, async (req, res) => {
    try {
        const order = await Order.findOne({ id: req.params.id });
        if (!order) {
            return res.status(404).json({ success: false, message: "Order Not Found" });
        }
        if (req.user.role !== "admin" && (!order.user || order.user.toString() !== req.user._id.toString())) {
            return res.status(403).json({ success: false, message: "Forbidden" });
        }
        if (order.status === "delivered" || order.status === "cancelled") {
            return res.status(400).json({ success: false, message: "This order cannot be cancelled" });
        }

        order.status = "cancelled";
        await order.save();

        for (const item of order.items) {
            if (mongoose.Types.ObjectId.isValid(item.id)) {
                await Product.findByIdAndUpdate(item.id, {
                    $inc: { stock: item.quantity, sold: -item.quantity }
                });
            }
        }

        res.json({ success: true, message: "Order Cancelled", order });
    } catch (err) {
        console.log("CANCEL ORDER ERROR:", err);
        res.status(500).json({ success: false, message: "Server Error" });
    }
});

// =======================
// Delete Order
// =======================
router.delete("/:id", authenticateAdmin, async (req, res) => {
    try {
        const order = await Order.findOneAndDelete({ id: req.params.id });

        if (!order) {
            return res.status(404).json({
                success: false,
                message: "Order Not Found"
            });
        }

        res.json({
            success: true,
            message: "Order Deleted Successfully"
        });

    } catch (err) {
        console.log("DELETE ORDER ERROR:", err);
        res.status(500).json({
            success: false,
            message: "Server Error"
        });
    }
});


module.exports = router;